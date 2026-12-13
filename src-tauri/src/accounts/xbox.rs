//! Bibliothèque Xbox (Game Pass et Microsoft Store), par le compte Microsoft.
//!
//! Connexion OAuth dans la fenêtre officielle de Microsoft, sans secret : l'identifiant de
//! l'application est public, il désigne Torii et pas l'utilisateur. Le jeton Microsoft donne
//! un jeton Xbox Live, qui donne un jeton XSTS, le seul que comprennent les services Xbox.
//!
//! ⚠️ `titlehub` donne un HISTORIQUE : les jeux lancés au moins une fois sur ce compte, achetés
//! ou via le Game Pass. Un jeu acheté et jamais lancé n'y est pas, et un jeu du Game Pass y
//! reste une fois l'abonnement terminé. La vraie liste des droits (`collections.mp.microsoft.com`)
//! répond 200 mais vide avec ce jeton : essayé, pas de quoi remplacer `titlehub`.
//!
//! La bibliothèque est gardée en instantané sur le disque, comme celles d'EA et de Battle.net :
//! le statut « installé » y est relevé à chaque lecture, sans réseau, donc la veille de la
//! bibliothèque voit passer une installation ou une désinstallation.

use crate::models::GameDto;
use crate::platforms::xbox as paquets;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Identifiant de l'application « Torii » inscrite chez Microsoft. Il n'est PAS secret.
const CLIENT_ID: &str = "1ef1fcdc-de17-4405-95e7-b0f348c8c5f4";
const AUTORITE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
/// ⚠️ `offline_access` et pas `XboxLive.offline_access` : avec cette autorité, Microsoft répond
/// `server_error` sans explication à la seconde (constaté à l'essai).
const SCOPE: &str = "XboxLive.signin offline_access";
/// Page d'arrivée de la fenêtre de connexion, qui reçoit `?code=…`.
pub const REDIRECT_URI: &str = "https://login.microsoftonline.com/common/oauth2/nativeclient";

/// Le service de statistiques accepte des lots ; 50 à la fois, comme à l'essai.
const LOT_STATS: usize = 50;

struct Jetons {
    acces: String,
    renouvellement: String,
}

/// Ce que comprennent les services Xbox : l'en-tête d'autorisation et l'identifiant du joueur.
struct IdentiteXbox {
    autorisation: String,
    xuid: String,
}

// --- Connexion --------------------------------------------------------------------------

/// L'adresse de la fenêtre de connexion, et le vérifieur PKCE à présenter avec le code.
pub fn adresse_connexion() -> Result<(String, String), String> {
    let mut alea = [0u8; 48];
    getrandom::fill(&mut alea).map_err(|e| e.to_string())?;
    let verifieur = URL_SAFE_NO_PAD.encode(alea);
    let defi = URL_SAFE_NO_PAD.encode(Sha256::digest(verifieur.as_bytes()));
    let adresse = format!(
        "{AUTORITE}/authorize?client_id={CLIENT_ID}&response_type=code&redirect_uri={}\
         &scope={}&code_challenge={defi}&code_challenge_method=S256&prompt=select_account",
        encoder(REDIRECT_URI),
        encoder(SCOPE),
    );
    Ok((adresse, verifieur))
}

/// Encode un paramètre d'adresse : tout ce qui n'est pas alphanumérique passe en `%XX`.
fn encoder(valeur: &str) -> String {
    valeur
        .bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Échange le code contre les jetons et prend le premier instantané de la bibliothèque.
/// Renvoie le jeton de renouvellement. 🔑 Rien n'est retenu si Xbox refuse le compte (pas de
/// profil, compte enfant) : mieux vaut le dire à la connexion qu'afficher un compte vide.
pub fn connecter(config_dir: &Path, code: &str, verifieur: &str) -> Result<String, String> {
    let jetons = demander_jetons(&[
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", REDIRECT_URI),
        ("code_verifier", verifieur),
    ])
    .ok_or(crate::locale::tr("Échec de l'échange du code Microsoft.", "Couldn't exchange the Microsoft code."))?;
    let identite = identite_xbox(&jetons.acces)?;
    let jeux = lire_bibliotheque(&identite)
        .ok_or(crate::locale::tr("Impossible de lire la bibliothèque Xbox.", "Couldn't read the Xbox library."))?;
    enregistrer(config_dir, &jeux);
    Ok(jetons.renouvellement)
}

/// Relit la bibliothèque en ligne et met l'instantané à jour. Silencieux en cas d'échec :
/// hors ligne ou jeton révoqué, on garde le dernier instantané.
pub fn rafraichir(config_dir: &Path, renouvellement: &str) {
    let Some(jetons) = demander_jetons(&[("grant_type", "refresh_token"), ("refresh_token", renouvellement)]) else {
        crate::journal::noter("AVERT", "Xbox : session non renouvelée, dernière bibliothèque connue gardée");
        return;
    };
    let mut creds = super::secrets::load(config_dir);
    // Compte déconnecté pendant l'appel : ne pas le reconnecter en douce.
    if creds.xbox_refresh_token.is_none() {
        return;
    }
    // Microsoft fait tourner ce jeton : l'ancien finit par ne plus valoir.
    creds.xbox_refresh_token = Some(jetons.renouvellement.clone());
    let _ = super::secrets::save(config_dir, &creds);

    let Ok(identite) = identite_xbox(&jetons.acces) else {
        return;
    };
    // Une liste vide n'efface rien, et un compte déconnecté entre-temps ne laisse pas de trace.
    let connecte = || super::secrets::load(config_dir).xbox_refresh_token.is_some();
    if let Some(jeux) = lire_bibliotheque(&identite).filter(|j| !j.is_empty()) {
        if connecte() {
            enregistrer(config_dir, &jeux);
        }
    }
}

fn demander_jetons(extra: &[(&str, &str)]) -> Option<Jetons> {
    let mut formulaire = vec![("client_id", CLIENT_ID), ("scope", SCOPE)];
    formulaire.extend_from_slice(extra);
    let json: Value = ureq::post(&format!("{AUTORITE}/token"))
        .timeout(Duration::from_secs(20))
        .send_form(&formulaire)
        .ok()?
        .into_json()
        .ok()?;
    Some(Jetons {
        acces: json["access_token"].as_str()?.to_string(),
        renouvellement: json["refresh_token"].as_str()?.to_string(),
    })
}

fn identite_xbox(acces: &str) -> Result<IdentiteXbox, String> {
    let refus = || crate::locale::tr("Xbox a refusé la connexion.", "Xbox refused the sign-in.").to_string();
    let xbl: Value = ureq::post("https://user.auth.xboxlive.com/user/authenticate")
        .timeout(Duration::from_secs(20))
        .set("x-xbl-contract-version", "1")
        .send_json(json!({
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT",
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={acces}"),
            },
        }))
        .map_err(|_| refus())?
        .into_json()
        .map_err(|_| refus())?;
    let jeton_utilisateur = xbl["Token"].as_str().ok_or_else(refus)?;

    let reponse = ureq::post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .timeout(Duration::from_secs(20))
        .set("x-xbl-contract-version", "1")
        .send_json(json!({
            "RelyingParty": "http://xboxlive.com",
            "TokenType": "JWT",
            "Properties": { "SandboxId": "RETAIL", "UserTokens": [jeton_utilisateur] },
        }));
    let xsts: Value = match reponse {
        Ok(r) => r.into_json().map_err(|_| refus())?,
        // Le service dit pourquoi il refuse : le seul cas utile à expliquer est l'absence de profil.
        Err(ureq::Error::Status(_, r)) => {
            let detail: Value = r.into_json().unwrap_or_default();
            return Err(match detail["XErr"].as_u64() {
                Some(2148916233) => crate::locale::tr(
                    "Ce compte Microsoft n'a pas de profil Xbox.",
                    "This Microsoft account has no Xbox profile.",
                )
                .to_string(),
                _ => refus(),
            });
        }
        Err(_) => return Err(refus()),
    };
    let joueur = &xsts["DisplayClaims"]["xui"][0];
    let (Some(jeton), Some(uhs), Some(xuid)) = (xsts["Token"].as_str(), joueur["uhs"].as_str(), joueur["xid"].as_str()) else {
        return Err(refus());
    };
    Ok(IdentiteXbox {
        autorisation: format!("XBL3.0 x={uhs};{jeton}"),
        xuid: xuid.to_string(),
    })
}

// --- Bibliothèque -----------------------------------------------------------------------

/// Les jeux PC du compte, avec leur temps de jeu. `None` si le service n'a pas répondu : il ne
/// faut surtout pas écraser l'instantané par une liste vide.
fn lire_bibliotheque(identite: &IdentiteXbox) -> Option<Vec<GameDto>> {
    let adresse = format!(
        "https://titlehub.xboxlive.com/users/xuid({})/titles/titlehistory/decoration/detail,image",
        identite.xuid
    );
    let json: Value = ureq::get(&adresse)
        .timeout(Duration::from_secs(30))
        .set("Authorization", &identite.autorisation)
        .set("x-xbl-contract-version", "2")
        .set("Accept-Language", if crate::locale::en() { "en-US" } else { "fr-FR" })
        .call()
        .ok()?
        .into_json()
        .ok()?;
    let mut jeux = jeux_de_titlehub(&json)?;
    appliquer_temps_de_jeu(identite, &mut jeux);
    Some(jeux.into_iter().map(|(_, jeu)| jeu).collect())
}

/// Les jeux retenus, chacun avec son `titleId` (il sert à demander le temps de jeu).
fn jeux_de_titlehub(json: &Value) -> Option<Vec<(String, GameDto)>> {
    let titres = json["titles"].as_array()?;
    Some(titres.iter().filter_map(jeu_de_titre).collect())
}

/// Un titre de `titlehub` devient un jeu s'il se joue sur PC. 🔑 Il faut aussi un `pfn`, le nom de
/// son paquet Windows : les entrées `Win32` (CS:GO, VALORANT… vus par la Game Bar) n'en ont pas,
/// elles viennent d'autres launchers, et les jeux console ne se lancent pas depuis un PC.
fn jeu_de_titre(titre: &Value) -> Option<(String, GameDto)> {
    if titre["type"].as_str() != Some("Game") {
        return None;
    }
    let pfn = titre["pfn"].as_str().filter(|p| !p.is_empty())?;
    if !titre["devices"].as_array()?.iter().any(|d| d.as_str() == Some("PC")) {
        return None;
    }
    let title = paquets::titre_propre(titre["name"].as_str()?);
    if title.is_empty() {
        return None;
    }
    let title_id = titre["titleId"].as_str().unwrap_or_default().to_string();
    let detail = &titre["detail"];
    let produit = detail["availabilities"]
        .as_array()
        .and_then(|a| a.iter().find_map(|d| d["ProductId"].as_str()));
    let image = |types: &[&str]| -> Option<String> {
        let images = titre["images"].as_array()?;
        types.iter().find_map(|t| {
            images
                .iter()
                .find(|i| i["type"].as_str() == Some(t))
                .and_then(|i| i["url"].as_str())
                .map(str::to_string)
        })
    };
    let captures = titre["images"]
        .as_array()
        .map(|images| {
            images
                .iter()
                .filter(|i| i["type"].as_str() == Some("Screenshot"))
                .filter_map(|i| i["url"].as_str())
                .take(6)
                .map(|u| adresse_image(u, 1280))
                .collect()
        })
        .unwrap_or_default();
    let jeu = GameDto {
        id: paquets::id(pfn),
        title,
        platform: "xbox".into(),
        installed: false,
        // Joué n'est pas possédé : rien ne dit si le jeu a été acheté ou s'il vient du Game Pass.
        owned: false,
        // Portrait d'abord : c'est le format des cartes de la grille. La jaquette carrée ensuite.
        cover_url: image(&["Poster", "BrandedKeyArt", "BoxArt"])
            .or_else(|| titre["displayImage"].as_str().map(str::to_string))
            .map(|u| adresse_image(&u, 600)),
        hero_url: image(&["SuperHeroArt", "TitledHeroArt"]).map(|u| adresse_image(&u, 1920)),
        screenshots: captures,
        last_played: titre["titleHistory"]["lastTimePlayed"].as_str().and_then(date_unix),
        description: detail["shortDescription"]
            .as_str()
            .or(detail["description"].as_str())
            .filter(|d| !d.is_empty())
            .map(str::to_string),
        developer: detail["developerName"].as_str().filter(|d| !d.is_empty()).map(str::to_string),
        year: detail["releaseDate"].as_str().and_then(|d| d.get(0..4)).and_then(|a| a.parse().ok()),
        // L'identifiant de produit ouvre la page du jeu ; à défaut, le nom du paquet (cf. `platforms`).
        launch_target: produit.unwrap_or(pfn).to_string(),
        ..Default::default()
    };
    Some((title_id, jeu))
}

/// Les images du Store arrivent en `http://` ou sans protocole, et bien plus grandes qu'il n'en
/// faut : le service les redimensionne à la demande.
pub(crate) fn adresse_image(url: &str, largeur: u32) -> String {
    let sure = match url.strip_prefix("http://") {
        Some(reste) => format!("https://{reste}"),
        None if url.starts_with("//") => format!("https:{url}"),
        None => url.to_string(),
    };
    if sure.contains('?') {
        sure
    } else {
        format!("{sure}?w={largeur}")
    }
}

/// Convertit une date UTC « 2026-08-22T11:23:45.1234567Z » en secondes Unix.
pub(crate) fn date_unix(s: &str) -> Option<i64> {
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (y, mo, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (h, mi, se) = (num(11..13)?, num(14..16)?, num(17..19)?);
    // Jours écoulés depuis l'époque Unix (algorithme « days_from_civil »).
    let y = if mo <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if mo > 2 { mo - 3 } else { mo + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146097 + doe - 719468) * 86400 + h * 3600 + mi * 60 + se)
}

/// Complète les jeux avec leur temps de jeu. Best-effort : sans réponse, ils restent sans.
fn appliquer_temps_de_jeu(identite: &IdentiteXbox, jeux: &mut [(String, GameDto)]) {
    for lot in jeux.chunks_mut(LOT_STATS) {
        let stats: Vec<Value> = lot
            .iter()
            .filter(|(id, _)| !id.is_empty())
            .map(|(id, _)| json!({ "name": "MinutesPlayed", "titleId": id }))
            .collect();
        let reponse = ureq::post("https://userstats.xboxlive.com/batch")
            .timeout(Duration::from_secs(20))
            .set("Authorization", &identite.autorisation)
            .set("x-xbl-contract-version", "2")
            .send_json(json!({ "arrangebyfield": "xuid", "xuids": [identite.xuid], "stats": stats }));
        let Some(json) = reponse.ok().and_then(|r| r.into_json::<Value>().ok()) else {
            continue;
        };
        let minutes = minutes_par_titre(&json);
        for (id, jeu) in lot.iter_mut() {
            if let Some(&m) = minutes.get(id.as_str()) {
                jeu.playtime_minutes = Some(m);
            }
        }
    }
}

/// `titleId` → minutes jouées, d'après la réponse de `userstats`. Un jeu à 0 minute n'y figure
/// pas : « 0 » se distingue mal de « inconnu » dans l'interface.
fn minutes_par_titre(json: &Value) -> HashMap<String, u32> {
    let Some(stats) = json["statlistscollection"][0]["stats"].as_array() else {
        return HashMap::new();
    };
    stats
        .iter()
        .filter_map(|s| {
            let id = s["titleid"].as_str().or(s["titleId"].as_str())?;
            let valeur = s["value"].as_str().and_then(|v| v.parse::<f64>().ok()).or(s["value"].as_f64())?;
            (valeur >= 1.0).then(|| (id.to_string(), valeur as u32))
        })
        .collect()
}

// --- Instantané sur le disque -----------------------------------------------------------

fn fichier(config_dir: &Path) -> PathBuf {
    config_dir.join("xbox_library_v2.json")
}

/// Écriture atomique : la veille relit ce fichier toutes les 10 s, et un fichier à moitié écrit
/// ferait disparaître tous les jeux Xbox le temps d'un relevé.
fn enregistrer(config_dir: &Path, jeux: &[GameDto]) {
    let Ok(json) = serde_json::to_string(jeux) else {
        return;
    };
    let chemin = fichier(config_dir);
    let temporaire = chemin.with_extension("tmp");
    if std::fs::write(&temporaire, json).is_ok() {
        let _ = std::fs::rename(&temporaire, &chemin);
    }
}

fn instantane(config_dir: &Path) -> Vec<GameDto> {
    std::fs::read_to_string(fichier(config_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Les jeux Xbox connus (compte et PC) que le PC Game Pass comprend aujourd'hui.
/// `None` si Microsoft n'a pas répondu : on ne sait pas, ce qui n'est pas « non ».
///
/// Ça parle du jeu, pas du joueur : l'abonnement n'est jamais lu, et un jeu acheté peut très
/// bien être au catalogue.
pub fn au_game_pass(config_dir: &Path) -> Option<Vec<String>> {
    // Dans l'instantané, la cible d'un jeu est encore son identifiant de produit.
    let mut produits: Vec<(String, String)> =
        instantane(config_dir).into_iter().map(|j| (j.id, j.launch_target)).collect();
    produits.extend(paquets::produits_installes());
    if produits.is_empty() {
        return Some(Vec::new());
    }
    let demandes: Vec<String> = produits.iter().map(|(_, produit)| produit.clone()).collect();
    let inclus = crate::metadata::gamepass::inclus_pc(&demandes, config_dir)?;
    let mut ids: Vec<String> =
        produits.into_iter().filter(|(_, produit)| inclus.contains(produit)).map(|(id, _)| id).collect();
    ids.sort();
    ids.dedup();
    Some(ids)
}

/// L'instantané. Les jeux au format actuel y restent « non installés » : c'est le relevé des
/// paquets ([`crate::platforms::xbox::scan`]) qui les dit installés, et la fusion par id réunit
/// les deux. Les anciens paquets, qu'il ne sait pas reconnaître seul, sont complétés ici.
pub fn load_library(config_dir: &Path) -> Vec<GameDto> {
    let mut jeux = instantane(config_dir);
    paquets::completer_anciens_paquets(&mut jeux);
    jeux
}

pub fn oublier(config_dir: &Path) {
    let _ = std::fs::remove_file(fichier(config_dir));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn images_en_https_et_a_la_bonne_taille() {
        assert_eq!(adresse_image("http://store-images.s-microsoft.com/image/a", 600), "https://store-images.s-microsoft.com/image/a?w=600");
        assert_eq!(adresse_image("//store-images.s-microsoft.com/image/a", 600), "https://store-images.s-microsoft.com/image/a?w=600");
        assert_eq!(adresse_image("https://x/y?w=10", 600), "https://x/y?w=10");
    }

    #[test]
    fn date_avec_fractions_de_seconde() {
        assert_eq!(date_unix("2026-08-22T11:23:45.1234567Z"), Some(1_787_397_825));
        assert_eq!(date_unix("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(date_unix("pas une date"), None);
    }

    #[test]
    fn seuls_les_jeux_pc_a_paquet_sont_retenus() {
        let json = json!({ "titles": [
            { "type": "Game", "name": "Avowed", "pfn": "Obsidian.Avowed_abc", "titleId": "1", "devices": ["PC", "XboxSeries"],
              "displayImage": "http://store-images.s-microsoft.com/image/d",
              "images": [{ "type": "BoxArt", "url": "http://i/box" }, { "type": "Poster", "url": "http://i/poster" },
                         { "type": "SuperHeroArt", "url": "http://i/hero" }, { "type": "Screenshot", "url": "http://i/s1" }],
              "titleHistory": { "lastTimePlayed": "1970-01-02T00:00:00.000Z" },
              "detail": { "shortDescription": "Un RPG.", "developerName": "Obsidian", "genres": ["Jeu de rôle"],
                          "releaseDate": "2025-02-18T00:00:00Z", "availabilities": [{ "ProductId": "9NB" }] } },
            { "type": "Game", "name": "Valorant", "pfn": null, "titleId": "2", "devices": ["Win32"] },
            { "type": "Game", "name": "Skate 3", "pfn": "EA.Skate_abc", "titleId": "3", "devices": ["Xbox360", "XboxOne"] },
            { "type": "Application", "name": "Une appli", "pfn": "A.B_abc", "titleId": "4", "devices": ["PC"] },
            { "type": "Game", "name": "Sans fiche", "pfn": "A.C_abc", "titleId": "5", "devices": ["PC"] },
        ] });
        let jeux = jeux_de_titlehub(&json).unwrap();
        assert_eq!(jeux.len(), 2);

        let (id, avowed) = &jeux[0];
        assert_eq!(id, "1");
        assert_eq!(avowed.id, "xbox:obsidian.avowed_abc");
        assert_eq!(avowed.platform, "xbox");
        assert!(!avowed.installed && !avowed.owned);
        assert_eq!(avowed.cover_url.as_deref(), Some("https://i/poster?w=600"));
        assert_eq!(avowed.hero_url.as_deref(), Some("https://i/hero?w=1920"));
        assert_eq!(avowed.screenshots, vec!["https://i/s1?w=1280".to_string()]);
        assert_eq!(avowed.last_played, Some(86400));
        assert_eq!(avowed.description.as_deref(), Some("Un RPG."));
        assert_eq!(avowed.year, Some(2025));
        assert_eq!(avowed.launch_target, "9NB");

        // Sans identifiant de produit, le nom du paquet sert de cible. Sans image, pas de jaquette.
        let (_, sans_fiche) = &jeux[1];
        assert_eq!(sans_fiche.launch_target, "A.C_abc");
        assert_eq!(sans_fiche.cover_url, None);
    }

    #[test]
    fn une_reponse_sans_titres_n_ecrase_rien() {
        assert!(jeux_de_titlehub(&json!({ "error": "non" })).is_none());
    }

    #[test]
    fn temps_de_jeu_en_texte_ou_en_nombre() {
        let json = json!({ "statlistscollection": [{ "stats": [
            { "titleid": "1", "name": "MinutesPlayed", "value": "125" },
            { "titleId": "2", "name": "MinutesPlayed", "value": 30.0 },
            { "titleid": "3", "name": "MinutesPlayed", "value": "0" },
            { "titleid": "4", "name": "MinutesPlayed" },
        ] }] });
        let minutes = minutes_par_titre(&json);
        assert_eq!(minutes.get("1"), Some(&125));
        assert_eq!(minutes.get("2"), Some(&30));
        assert_eq!(minutes.get("3"), None);
        assert_eq!(minutes.get("4"), None);
    }

    #[test]
    fn adresse_de_connexion_sans_secret_et_avec_pkce() {
        let (adresse, verifieur) = adresse_connexion().unwrap();
        assert!(adresse.contains("code_challenge_method=S256"));
        assert!(adresse.contains("scope=XboxLive.signin%20offline_access"));
        assert!(!adresse.contains(&verifieur), "le vérifieur ne doit jamais partir dans l'adresse");
        assert!(verifieur.len() >= 43, "PKCE exige au moins 43 caractères");
    }

    #[test]
    fn instantane_relu_sans_reseau() {
        let dir = std::env::temp_dir().join(format!("torii-xbox-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        assert!(load_library(&dir).is_empty());
        enregistrer(&dir, &[GameDto {
            id: "xbox:editeur.jeuabsent_zzz".into(),
            title: "Jeu".into(),
            platform: "xbox".into(),
            launch_target: "9NB".into(),
            ..Default::default()
        }]);
        let jeux = load_library(&dir);
        assert_eq!(jeux.len(), 1);
        assert!(!jeux[0].installed);
        assert_eq!(jeux[0].launch_target, "9NB");

        oublier(&dir);
        assert!(load_library(&dir).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
