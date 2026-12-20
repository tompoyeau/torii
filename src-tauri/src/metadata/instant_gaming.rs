//! L'adresse d'un jeu sur **Instant Gaming**, pour le bouton « Voir sur Instant Gaming » de la
//! fiche Boutique.
//!
//! ⚠️ ACCORD AVEC ISTHEREANYDEAL (20/12/2026) : ITAD est la SEULE source de prix. Ce module ne
//! lit donc QUE l'adresse de la fiche : aucun prix, aucune remise, ni lus ni renvoyés. Ne
//! jamais y rajouter de prix, même « juste pour trier ».
//!
//! Instant Gaming n'a **pas d'API publique**. L'adresse `?ajax=true` de sa recherche renvoie
//! un **fragment HTML** avec les cartes produits, qu'on lit au mieux (⚠️ fragile : si le site
//! change, on ne trouve plus la fiche et le bouton retombe sur la recherche). Un seul appel par
//! jeu, à la demande d'une fiche ouverte, jamais en masse. Mêmes règles que
//! `store/src/instant_gaming.js` pour la version web.

use std::collections::HashMap;
use std::sync::Mutex;

/// Recherches Instant Gaming. ⚠️ Le **chemin change avec la langue** : `/fr/rechercher/`
/// et `/en/search/`. Mesuré — `/fr/search/` et `/fr/recherche/` répondent 404, l'adresse
/// française se lit dans le formulaire de la page d'accueil FR.
const RECHERCHE_FR: &str = "https://www.instant-gaming.com/fr/rechercher/";
const RECHERCHE_EN: &str = "https://www.instant-gaming.com/en/search/";

const BROWSER_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

/// Ce qu'on a déjà trouvé pendant cette session (adresse ou « absent »), par langue et titre :
/// rouvrir une fiche ne redemande rien. Les pannes ne sont pas retenues.
static TROUVES: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// Clé de rapprochement d'un titre (minuscules alphanumériques).
fn key(title: &str) -> String {
    title
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Le premier attribut `attr="..."` de `block`.
fn attr<'a>(block: &'a str, attr: &str) -> Option<&'a str> {
    let pat = format!("{attr}=\"");
    let i = block.find(&pat)? + pat.len();
    let rest = &block[i..];
    let j = rest.find('"')?;
    Some(&rest[..j])
}

/// Décode le minimum d'entités HTML rencontrées dans les titres.
fn decode(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&#039;", "'")
        .replace("&#39;", "'")
        .replace("&quot;", "\"")
        .trim()
        .to_string()
}

/// L'adresse de la fiche d'un jeu sur Instant Gaming (édition PC, titre exact).
/// `Ok(None)` s'il n'y est pas ; `Err(())` si le site n'a pas répondu (le bouton cherchera).
///
/// 🔑 DEUX NOMS PLUTÔT QU'UN. Le titre vient du comparateur, qui ne nomme pas toujours le
/// jeu comme Instant Gaming : « Dying Light: The Beast Restored Land » d'un côté, « Dying
/// Light: The Beast » de l'autre — et chercher le premier chez IG ne ramène RIEN. Faute de
/// résultat, on réessaie donc avec le nom du jeu sur Steam (`steam_appid`), celui que les
/// revendeurs de clés reprennent. Le titre doit toujours correspondre exactement : on
/// change de nom, pas d'exigence.
pub fn lien(title: &str, steam_appid: Option<u64>) -> Result<Option<String>, ()> {
    let francais = crate::locale::langue() == crate::locale::Langue::Fr;
    let cle_session = format!("{}|{}|{}", francais, steam_appid.unwrap_or(0), key(title));
    if let Some(deja) = TROUVES.lock().ok().and_then(|t| t.as_ref()?.get(&cle_session).cloned()) {
        return Ok(deja);
    }

    let mut trouve = trouver(title, francais)?;
    if trouve.is_none() {
        if let Some(nom) = steam_appid.and_then(super::steam_store::nom) {
            if key(&nom) != key(title) {
                trouve = trouver(&nom, francais)?;
            }
        }
    }
    // 🔑 Le slug anglais placé sous `/fr/` est redirigé (301) par IG vers son équivalent
    // français : on francise donc l'URL d'un résultat venu du repli sans avoir à connaître
    // son slug FR. Mesuré sur `/fr/4824-buy-elden-ring-pc-steam/`.
    if francais {
        trouve = trouve.map(|u| u.replace("instant-gaming.com/en/", "instant-gaming.com/fr/"));
    }
    if let Ok(mut t) = TROUVES.lock() {
        t.get_or_insert_with(HashMap::new).insert(cle_session, trouve.clone());
    }
    Ok(trouve)
}

/// L'adresse exacte pour un nom de jeu, sur le site de la langue.
fn trouver(title: &str, francais: bool) -> Result<Option<String>, ()> {
    let want = key(title);
    if want.chars().count() < 3 {
        return Ok(None);
    }
    // En français : le site FRANÇAIS d'abord, c'est là qu'on veut envoyer l'utilisateur.
    // Repli sur l'anglais quand IG a traduit le titre du jeu et que le rapprochement échoue
    // (« Shadow of the Erdtree » y devient « L'ombre de l'Arbre-monde »).
    if francais {
        if let Some(u) = cherche(RECHERCHE_FR, title, &want)? {
            return Ok(Some(u));
        }
    }
    cherche(RECHERCHE_EN, title, &want)
}

/// Interroge une des recherches IG et en tire l'adresse exacte.
fn cherche(base: &str, title: &str, want: &str) -> Result<Option<String>, ()> {
    let body = ureq::get(&format!("{base}?q={}&ajax=true", urlencode(title)))
        .set("User-Agent", BROWSER_UA)
        .set("X-Requested-With", "XMLHttpRequest")
        .timeout(std::time::Duration::from_secs(12))
        .call()
        .map_err(|_| ())?
        .into_string()
        .map_err(|_| ())?;
    Ok(parse(&body, want))
}

/// Rang d'une plateforme, du plus voulu au moins voulu ; `None` si ce n'est pas une édition PC.
/// Torii est un launcher PC, et Steam le cas le plus courant : « PC (Steam) » d'abord, puis les
/// autres éditions purement PC (GOG, EA…), et en dernier les clés mixtes console et PC (« Xbox
/// Series X|S / PC (Microsoft Store) », sorties avant les autres pour Hades II).
fn rang_plateforme(platform: &str) -> Option<u8> {
    if platform.is_empty() {
        return Some(1);
    }
    if !platform.contains("pc") {
        return None;
    }
    if platform.starts_with("pc") {
        return Some(if platform.contains("steam") { 0 } else { 1 });
    }
    Some(2)
}

/// L'adresse de l'édition PC d'un fragment de recherche, pour un titre normalisé `want`.
/// Entre plusieurs éditions PC, [`rang_plateforme`]. Séparé de `lien` pour être testable sans réseau.
fn parse(body: &str, want: &str) -> Option<String> {
    let mut retenu: Option<(u8, String)> = None;
    // Chaque produit = un bloc <article class="item ..."> … </article>.
    for block in body.split("<article").skip(1) {
        // Titre : <span class="title" title="...">.
        let Some(prod_title) = block
            .split("class=\"title\"")
            .nth(1)
            .and_then(|s| attr(s, "title"))
            .map(decode)
        else {
            continue;
        };

        // Lien produit (href du <a class="cover">).
        let Some(href) = attr(block, "href").filter(|h| h.starts_with("https://www.instant-gaming.com/")) else {
            continue;
        };

        // Les titres IG sont suffixés « <Nom> - <Plateforme> (<Boutique>) »
        // (ex. « Elden Ring - PC (Steam) », « … - Switch 2 », « … - PS4 & PS5 »).
        // On isole le nom (avant le dernier « - ») et on ne garde que les éditions PC.
        let (name, platform) = match prod_title.rfind(" - ") {
            Some(i) => (prod_title[..i].trim(), prod_title[i + 3..].to_lowercase()),
            None => (prod_title.as_str(), String::new()),
        };
        let Some(rang) = rang_plateforme(&platform) else { continue };

        // Titre exact (normalisé, hors suffixe plateforme) → écarte les DLC et éditions
        // (« Elden Ring Shadow of the Erdtree », « … Nightreign », « … Deluxe »).
        if key(name) == want && retenu.as_ref().is_none_or(|(r, _)| rang < *r) {
            retenu = Some((rang, href.to_string()));
        }
    }
    retenu.map(|(_, u)| u)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Fragment calqué sur la vraie structure IG (recherche « elden ring ») : un DLC PC,
    // une version console, et le jeu de base PC (celui qu'on doit retenir).
    const FRAG: &str = r#"
    <article class="item">
      <a class="cover" href="https://www.instant-gaming.com/en/16007-buy-elden-ring-shadow-of-the-erdtree-edition-pc-steam/" title="buy ...">
      <div class="name"><span class="title" title="Elden Ring Shadow of the Erdtree Edition - PC (Steam)">x</span></div>
      <div class="discount">-21%</div><div class="price">31.49&nbsp;€</div>
    </article>
    <article class="item">
      <a class="cover" href="https://www.instant-gaming.com/en/19051-buy-elden-ring-tarnished-edition-switch-2/" title="buy ...">
      <div class="name"><span class="title" title="Elden Ring Tarnished Edition - Switch 2">x</span></div>
    </article>
    <article class="item">
      <a class="cover" href="https://www.instant-gaming.com/en/4824-buy-elden-ring-pc-steam/" title="buy ...">
      <div class="name"><span class="title" title="Elden Ring - PC (Steam)">x</span></div>
      <div class="discount">-14%</div><div class="price">51.39&nbsp;€</div>
    </article>"#;

    #[test]
    fn retient_l_edition_pc_du_jeu_de_base() {
        let u = parse(FRAG, "eldenring").expect("doit trouver le jeu de base");
        assert!(u.ends_with("4824-buy-elden-ring-pc-steam/"), "ni le DLC ni la Switch : {u}");
    }

    #[test]
    fn prefere_steam_aux_cles_mixtes_et_aux_autres_boutiques() {
        let frag = r#"
        <article class="item"><a class="cover" href="https://www.instant-gaming.com/en/22189-buy-hades-ii-xbox-series-x-s-pc-microsoft-store/">
          <span class="title" title="Hades II - Xbox Series X|S / PC (Microsoft Store)">x</span></article>
        <article class="item"><a class="cover" href="https://www.instant-gaming.com/en/1-buy-hades-ii-pc-epic/">
          <span class="title" title="Hades II - PC (Epic Games)">x</span></article>
        <article class="item"><a class="cover" href="https://www.instant-gaming.com/en/2-buy-hades-ii-pc-steam/">
          <span class="title" title="Hades II - PC (Steam)">x</span></article>"#;
        assert!(parse(frag, "hadesii").unwrap().ends_with("2-buy-hades-ii-pc-steam/"));
        let sans_steam = frag.split("<article").take(3).collect::<Vec<_>>().join("<article");
        assert!(parse(&sans_steam, "hadesii").unwrap().ends_with("1-buy-hades-ii-pc-epic/"));
    }

    #[test]
    fn rien_qui_corresponde() {
        assert!(parse(FRAG, "haloinfinite").is_none());
    }
}
