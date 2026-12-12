pub mod battlenet;
pub mod ea;
pub mod epic;
pub mod friends_games;
pub mod gog;
pub mod secrets;
pub mod steam;
pub mod xbox;

use crate::models::GameDto;
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use std::path::Path;

/// Régénère un **cookie communautaire Steam frais** via le refresh token (~200 j) quand la
/// session (~24 h) est expirée, et le **persiste**. `None` si pas de refresh token ou échec
/// du rejeu de login. Un `Some` = cookie valide (le rejeu a réussi). Partagé par tous les
/// chemins qui dépendent de la session communautaire (amis, profil, succès, en commun).
///
/// ⚠️ Ne touche PAS au cookie du magasin : chaque domaine a le sien, et le magasin traite
/// celui de la communauté en visiteur anonyme. Les écraser l'un par l'autre a vidé la
/// bibliothèque Steam en novembre 2026 (plus aucun repli possible côté magasin).
pub(crate) fn refresh_community_cookie(
    config_dir: &Path,
    creds: &secrets::Credentials,
    steam_id: Option<&str>,
) -> Option<String> {
    let rt = creds.steam_refresh_token.as_deref()?;
    let id = steam_id?;
    let fresh = steam::refresh_web_cookie(rt, id)?;
    let mut updated = secrets::load(config_dir);
    updated.steam_community = Some(fresh.clone());
    let _ = secrets::save(config_dir, &updated);
    Some(fresh)
}

/// Le même, pour le **cookie du magasin**, persisté dans `steam_login_secure`.
fn refresh_store_session(
    config_dir: &Path,
    creds: &secrets::Credentials,
    steam_id: &str,
) -> Option<String> {
    let rt = creds.steam_refresh_token.as_deref()?;
    let fresh = steam::refresh_store_cookie(rt, steam_id)?;
    let mut updated = secrets::load(config_dir);
    updated.steam_login_secure = Some(fresh.clone());
    let _ = secrets::save(config_dir, &updated);
    Some(fresh)
}

/// Liste d'amis Steam **avec régénération de session au besoin** : si le scrape renvoie vide
/// (cookie ~24 h expiré, symptôme = liste d'amis absente alors que le compte est « connecté »),
/// on régénère le cookie via le refresh token et on réessaie une fois. Sans ce repli, seul le
/// chemin biblio rafraîchissait la session → les amis restaient vides jusqu'au prochain scan.
pub fn steam_friends_list(config_dir: &Path) -> Vec<steam::Friend> {
    let creds = secrets::load(config_dir);
    let Some(steam_id) = creds.steam_id.clone().or_else(steam::detect_steam_id) else {
        return Vec::new();
    };
    if let Some(cookie) = creds
        .steam_community
        .clone()
        .or_else(|| creds.steam_login_secure.clone())
    {
        let list = steam::friends(&steam_id, &cookie);
        if !list.is_empty() {
            return list;
        }
    }
    match refresh_community_cookie(config_dir, &creds, Some(steam_id.as_str())) {
        Some(fresh) => steam::friends(&steam_id, &fresh),
        None => Vec::new(),
    }
}

/// Profil Steam de l'utilisateur connecté (pseudo + avatar), pour l'en-tête. `None` si
/// Steam non connecté ou profil inaccessible. Régénère la session au besoin (comme les amis).
pub fn steam_me(config_dir: &Path) -> Option<steam::SteamProfile> {
    let creds = secrets::load(config_dir);
    let steam_id = creds.steam_id.clone().or_else(steam::detect_steam_id)?;
    if let Some(cookie) = creds
        .steam_community
        .clone()
        .or_else(|| creds.steam_login_secure.clone())
    {
        if let Some(p) = steam::profile(&steam_id, &cookie) {
            return Some(p);
        }
    }
    let fresh = refresh_community_cookie(config_dir, &creds, Some(steam_id.as_str()))?;
    steam::profile(&steam_id, &fresh)
}

/// Succès Steam d'un jeu (`appid`) pour l'utilisateur connecté. `None` si Steam non connecté,
/// jeu sans succès, ou page indisponible. Régénère la session au besoin (comme les amis / le profil).
pub fn steam_achievements(config_dir: &Path, appid: u64) -> Option<steam::GameAchievements> {
    let creds = secrets::load(config_dir);
    let steam_id = creds.steam_id.clone().or_else(steam::detect_steam_id)?;
    if let Some(cookie) = creds
        .steam_community
        .clone()
        .or_else(|| creds.steam_login_secure.clone())
    {
        if let Some(a) = steam::achievements(&steam_id, appid, &cookie) {
            return Some(a);
        }
    }
    let fresh = refresh_community_cookie(config_dir, &creds, Some(steam_id.as_str()))?;
    steam::achievements(&steam_id, appid, &fresh)
}

/// Jeton d'accès Web API : le JWT d'un cookie de session Steam encore valable, sinon celui
/// d'une session régénérée par le refresh token. C'est l'auth de la bibliothèque, de la
/// wishlist (lecture comme écriture) et des jeux en commun avec les amis.
///
/// Par ordre de préférence : cookie du magasin stocké, cookie de la communauté stocké (sans
/// réseau), puis magasin régénéré, communauté régénérée.
pub(crate) fn steam_access_token(
    config_dir: &Path,
    creds: &secrets::Credentials,
    steam_id: &str,
) -> Option<String> {
    let stocke = |cookie: &Option<String>| cookie.as_deref().and_then(steam::session_access_token);
    stocke(&creds.steam_login_secure)
        .or_else(|| stocke(&creds.steam_community))
        .or_else(|| {
            let fresh = refresh_store_session(config_dir, creds, steam_id)?;
            steam::session_access_token(&fresh)
        })
        .or_else(|| {
            let fresh = refresh_community_cookie(config_dir, creds, Some(steam_id))?;
            steam::session_access_token(&fresh)
        })
}

/// Appids de la wishlist Steam, via le WebAPIToken (avec régénération de session au besoin,
/// comme les jeux possédés / les amis).
///
/// `Some(vec![])` sans compte Steam : il n'y a pas de wishlist Steam. `None` si Steam est relié
/// mais n'a pas pu répondre (session expirée, réseau) : on ne sait pas, ce qui n'est pas « vide ».
pub fn steam_wishlist_appids(config_dir: &Path) -> Option<Vec<u64>> {
    let creds = secrets::load(config_dir);
    let Some(steam_id) = creds.steam_id.clone().or_else(steam::detect_steam_id) else {
        return Some(Vec::new());
    };
    steam::wishlist(&steam_id, &steam_access_token(config_dir, &creds, &steam_id)?)
}

/// Pousse (ou retire) un jeu vers la **vraie wishlist Steam** (bonus). Best-effort :
/// même auth que la lecture (WebAPIToken). Renvoie `true` si Steam a confirmé ; `false`
/// sinon (le jeu reste de toute façon dans la wishlist Torii).
pub fn steam_set_wishlist(config_dir: &Path, appid: u64, add: bool) -> bool {
    let creds = secrets::load(config_dir);
    let Some(steam_id) = creds.steam_id.clone().or_else(steam::detect_steam_id) else {
        return false;
    };
    match steam_access_token(config_dir, &creds, &steam_id) {
        Some(token) => steam::set_wishlist(appid, add, &token).unwrap_or(false),
        None => false,
    }
}

/// Appids possédés sur Steam, contenus additionnels compris — pour dire, sur la fiche d'un
/// jeu, quelles extensions on a déjà. Gardés 10 minutes en mémoire : la fiche les consulte
/// à chaque ouverture, et la liste ne change qu'avec un achat.
///
/// ⚠️ IL FAUT UN COOKIE DU MAGASIN : celui de la communauté y est traité en visiteur
/// anonyme. Faute de cookie stocké valable, on en régénère un pour le magasin.
pub fn steam_owned_appids(config_dir: &Path) -> Option<HashSet<u64>> {
    static MEMOIRE: Mutex<Option<(Instant, HashSet<u64>)>> = Mutex::new(None);
    const DUREE: Duration = Duration::from_secs(600);
    if let Some((quand, ids)) = MEMOIRE.lock().ok()?.as_ref() {
        if quand.elapsed() < DUREE {
            return Some(ids.clone());
        }
    }
    let creds = secrets::load(config_dir);
    let ids = creds
        .steam_login_secure
        .as_deref()
        .and_then(steam::owned_appids)
        .or_else(|| {
            let steam_id = creds.steam_id.clone().or_else(steam::detect_steam_id)?;
            let magasin = refresh_store_session(config_dir, &creds, &steam_id)?;
            steam::owned_appids(&magasin)
        })?;
    if let Ok(mut m) = MEMOIRE.lock() {
        *m = Some((Instant::now(), ids.clone()));
    }
    Some(ids)
}

/// Récupère les jeux possédés via tous les comptes connectés.
pub fn owned_games(config_dir: &Path) -> Vec<GameDto> {
    let mut games = owned_online(config_dir);
    games.extend(owned_local(config_dir));
    games
}

/// Possédés qu'il faut demander en ligne : Steam, GOG et Epic.
pub fn owned_online(config_dir: &Path) -> Vec<GameDto> {
    let creds = secrets::load(config_dir);
    let mut games = Vec::new();

    // Steam, par ordre de préférence :
    // 1) jeton Web API (JWT du cookie du magasin, sinon de la communauté, régénérés au
    //    besoin via le refresh token) → bibliothèque familiale ou possédés : jeux seuls,
    //    noms, temps de jeu ;
    // 2) dynamicstore via la session du magasin (liste d'appids sans noms, DLC compris —
    //    repli : les titres « App <id> » ne se résolvent qu'à l'ouverture de la fiche) ;
    // 3) clé API (chemin avancé).
    let steam_id = creds.steam_id.clone().or_else(steam::detect_steam_id);
    let named = steam_id
        .as_deref()
        .filter(|_| creds.steam_login_secure.is_some() || creds.steam_community.is_some())
        .and_then(|id| Some((id, steam_access_token(config_dir, &creds, id)?)))
        .map(|(id, token)| steam::library_with_token(id, &token))
        .unwrap_or_default();

    if !named.is_empty() {
        games.extend(named);
    } else if let Some(cookie) = secrets::load(config_dir).steam_login_secure.as_deref() {
        // Relu : `steam_access_token` a pu régénérer le cookie du magasin entre-temps.
        games.extend(steam::owned_from_session(config_dir, cookie));
    } else if let Some(key) = creds.steam_api_key.as_deref() {
        if let Some(id) = &steam_id {
            games.extend(steam::owned_games(key, id));
        }
    }

    // GOG : refresh token OAuth → getFilteredProducts.
    if let Some(rt) = creds.gog_refresh_token.as_deref() {
        games.extend(gog::owned_games(config_dir, rt));
    }

    // Epic : refresh token OAuth → assets + catalogue.
    if let Some(rt) = creds.epic_refresh_token.as_deref() {
        games.extend(epic::owned_games(config_dir, rt));
    }

    // Xbox : met seulement l'instantané à jour, relu aussitôt par `owned_local`.
    if let Some(rt) = creds.xbox_refresh_token.as_deref() {
        xbox::rafraichir(config_dir, rt);
    }

    games
}

/// Possédés relus sur cette machine, sans réseau : les instantanés EA, Battle.net
/// et Xbox, dont le statut « installé » est relevé à l'instant.
pub fn owned_local(config_dir: &Path) -> Vec<GameDto> {
    // EA : snapshot de la bibliothèque pris à la connexion (API Juno) et mis en cache.
    let mut games = ea::load_library(config_dir);

    // Battle.net : snapshot pris à la connexion (API games-and-subs) et mis en cache.
    games.extend(battlenet::load_library(config_dir));

    // Xbox : jeux déjà lancés sur le compte, instantané tenu à jour par `owned_online`.
    games.extend(xbox::load_library(config_dir));

    games
}
