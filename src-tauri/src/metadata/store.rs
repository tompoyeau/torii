//! Boutique de découverte via **IsThereAnyDeal (ITAD)** (agrégateur de prix, 60+
//! boutiques, prix régionaux natifs). Torii ne vend pas : il **agrège** et le bouton
//! « Acheter » ouvre la vraie boutique. Visuels/description enrichis via IGDB.
//!
//! ITAD exige une clé d'API → jamais embarquée : relayée par le **Worker Cloudflare**
//! (comme IGDB), qui l'injecte côté serveur. On appelle donc `<proxy>/itad/<endpoint>`.
//! Avantages vs CheapShark : **prix EUR natifs** (`country=FR`, pas de conversion),
//! **lien d'achat direct** par boutique, match par **appid Steam** exact, plus bas
//! historiques, et pas de blocage IP sauvage.
//!
//! Usages, tous à la demande :
//! - `deals(page, sort)` : la vitrine (`GET /deals/v2`), grille « Toutes les offres » et
//!   carrousel « Promos du moment ».
//! - `giveaways()` : les jeux offerts (même endpoint, trié par prix).
//! - `search(query)` : recherche (`GET /games/search/v1` + `POST /games/prices/v3`).
//! - `game(id)` : fiche produit (`info` + `prices` + `overview`) + IGDB + Instant Gaming.
//!
//! Les rayons de l'accueil (vedette, meilleures ventes, genres…) sont dans `vitrine.rs` :
//! Steam y choisit les jeux, ce module-ci leur donne leur prix.

use super::{fiches_wishlist, secours, vitrine};
use crate::models::GameDto;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

const PROXY: &str = "https://torii-igdb-proxy.toriiapp.workers.dev/itad";
/// Chemin de l'appel « prix », pour la région couramment choisie.
///
/// ⚠️ C'ÉTAIT UNE CONSTANTE (`const COUNTRY: &str = "FR"`). Ça ne pouvait plus tenir : la
/// région est désormais un réglage, et elle peut changer pendant que l'application
/// tourne. Une fonction relit donc la valeur à chaque appel plutôt que de la figer à la
/// compilation.
///
/// 🔑 C'est le pays qui détermine la **devise** renvoyée par l'API — l'interface ne la
/// suppose plus, elle lit celle qui accompagne chaque prix (voir `lib/format.ts`).
fn chemin_prix() -> String {
    format!("games/prices/v3?country={}", crate::locale::region())
}
const PAGE_SIZE: u32 = 48;

/// Un jeu de la vitrine / des résultats de recherche (carte de grille).
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoreItem {
    /// Identifiant ITAD du jeu (UUID ; clé de la fiche produit).
    pub game_id: String,
    pub title: String,
    /// Jaquette (ITAD boxart) si disponible, sinon le front met un dégradé.
    pub cover_url: Option<String>,
    /// Prix actuel le plus bas, dans la devise `currency`.
    ///
    /// `None` : aucune boutique ne vend le jeu (pas encore sorti, le plus souvent). Seule
    /// la recherche en renvoie : un jeu qu'on cherche doit apparaître, ne serait-ce que pour
    /// l'ajouter à sa wishlist.
    pub price: Option<f64>,
    /// Prix normal (hors promo) ; == price si inconnu.
    pub normal_price: Option<f64>,
    /// Devise des montants ci-dessus (`EUR`, `USD`…), telle que renvoyée avec eux.
    ///
    /// 🔑 Lue dans la réponse, jamais supposée : c'est le pays interrogé qui la décide
    /// (`locale::region`), et l'interface ne formate plus un prix sans elle — un montant
    /// américain affiché « 59,99 € » serait un chiffre faux, pas une approximation.
    /// Vide si la source n'en a pas donné ; l'interface retombe alors sur la devise
    /// attendue pour la région.
    pub currency: String,
    /// Remise en % entier (0 = pas de promo / inconnu).
    pub savings: u32,
    /// Boutique de la meilleure offre (vide si non résolu).
    pub store_name: String,
    /// Lien d'achat direct.
    pub buy_url: String,
    /// Bannière paysage (ITAD `banner600`, 600×344) : carrousels de l'accueil.
    pub banner_url: Option<String>,
    /// L'offre touche le plus bas historique du jeu (drapeau ITAD `H`, ou `N` pour un
    /// nouveau record). Le drapeau `S` (plus bas de CETTE boutique) n'est pas retenu :
    /// annoncer un record qui n'en est un que chez un vendeur serait trompeur.
    pub record: bool,
    /// Fin annoncée de l'offre (ISO 8601), si le vendeur la donne.
    pub expiry: Option<String>,
    /// Sortie annoncée d'un jeu sans offre qui n'est PAS ENCORE SORTI (recherche seulement) :
    /// la carte la montre à la place du prix.
    pub sortie: Option<super::vitrine::Sortie>,
    /// Heure du relevé (Unix, secondes) d'un prix de secours : le comparateur n'a pas répondu,
    /// c'est le dernier prix connu (`metadata::secours`). `None` pour un prix du moment.
    pub releve: Option<u64>,
}

/// Suggestion d'autocomplétion (recherche instantanée, sans prix → rapide).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub game_id: String,
    pub title: String,
    pub cover_url: Option<String>,
}

/// Une offre d'une boutique (ligne du comparatif de la fiche produit).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StorePrice {
    pub store_name: String,
    pub price: f64,
    pub retail_price: f64,
    /// Devise des montants ci-dessus (`EUR`, `USD`…), telle que renvoyée avec eux.
    ///
    /// 🔑 Lue dans la réponse, jamais supposée : c'est le pays interrogé qui la décide
    /// (`locale::region`), et l'interface ne formate plus un prix sans elle — un montant
    /// américain affiché « 59,99 € » serait un chiffre faux, pas une approximation.
    /// Vide si la source n'en a pas donné ; l'interface retombe alors sur la devise
    /// attendue pour la région.
    pub currency: String,
    pub savings: u32,
    pub buy_url: String,
    /// `false` si l'offre est en rupture de stock (Instant Gaming). Les offres ITAD
    /// sont toujours considérées disponibles (elles proviennent de deals en cours).
    pub available: bool,
    /// Plateformes d'activation de l'offre selon ITAD (`Steam`, `GOG`, `Drm Free`…).
    pub drm: Vec<String>,
    /// Fin annoncée de l'offre (ISO 8601).
    pub expiry: Option<String>,
    /// Code promo à saisir chez le vendeur pour obtenir ce prix.
    pub voucher: Option<String>,
}

/// Une note critique ou communautaire (ITAD `games/info/v2` → `reviews`).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoreReview {
    /// `Steam`, `Metascore` ou `OpenCritic`.
    pub source: String,
    pub score: u32,
    pub count: u64,
    pub url: Option<String>,
}

/// Fiche produit : comparatif de prix + métadonnée descriptive (IGDB, Steam).
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoreGame {
    pub game_id: String,
    pub title: String,
    pub cover_url: Option<String>,
    pub hero_url: Option<String>,
    /// Appid Steam, si le jeu y est vendu.
    pub app_id: Option<u64>,
    /// Date de sortie (`AAAA-MM-JJ`) selon ITAD.
    pub release_date: Option<String>,
    pub developers: Vec<String>,
    pub publishers: Vec<String>,
    pub reviews: Vec<StoreReview>,
    /// Joueurs Steam sur 24 h et record historique (ITAD `players`).
    pub players_day: Option<u64>,
    pub players_peak: Option<u64>,
    /// Personnes qui suivent ce jeu sur le comparateur.
    pub waitlisted: Option<u64>,
    /// Plus bas des 3 derniers mois et de l'année (même devise que `cheapest_ever`).
    pub low_3m: Option<f64>,
    pub low_1y: Option<f64>,
    /// Ce que Steam sait du jeu (captures, langues, configuration…), s'il y est vendu.
    pub steam: Option<super::fiche::FicheSteam>,
    /// Prix le plus bas jamais atteint, si connu.
    pub cheapest_ever: Option<f64>,
    /// Devise de `cheapest_ever` (les offres portent chacune la leur).
    pub currency: String,
    /// Heure du relevé des offres, si ce sont les dernières connues (voir `StoreItem::releve`).
    pub releve: Option<u64>,
    /// Offres par boutique, triées par prix croissant.
    pub prices: Vec<StorePrice>,
    pub description: Option<String>,
    pub genre: Option<String>,
    pub developer: Option<String>,
    pub year: Option<i64>,
    pub screenshots: Vec<String>,
    /// La fiche est partie sans attendre IGDB : le reste se demande à [`complement`].
    pub a_completer: bool,
}

// --- Accès HTTP au proxy ITAD -------------------------------------------------

/// 🔑 **PAUSE APRÈS UN REFUS DU COMPARATEUR.** La clé ITAD est UNE pour tous les
/// utilisateurs de Torii (relayée par le proxy) : quand ITAD répond 429, chaque appel de
/// plus prolonge la saturation pour tout le monde. Mesuré le 22 octobre 2026 : deux
/// saturations de plusieurs minutes en une soirée d'essais de la nouvelle Boutique, et
/// pendant ce temps l'application continuait d'appeler (rayons, fiches, wishlist).
/// Après un 429, plus aucun appel au comparateur pendant `Retry-After` (60 s par défaut,
/// borné entre 10 s et 10 min) : les fonctions répondent avec les derniers prix connus
/// (`metadata::secours`), ou « rien », sans réseau. L'interface le dit, et redemande toute
/// seule à la fin ([`reprise`]).
static PAUSE_JUSQUA: AtomicU64 = AtomicU64::new(0);
const PAUSE_DEFAUT: u64 = 60;

fn secondes() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Quand redemander ce qui manque : fin de la pause, ou une minute après une panne. Le proxy
/// l'annonce aussi avec ses réponses de secours (`x-torii-reprise`).
static REPRISE_A: AtomicU64 = AtomicU64::new(0);

/// Marge après l'échéance : un chargement parti juste avant la fin d'une pause revient vide
/// juste après, et il faut encore le dire.
const MARGE_REPRISE: u64 = 30;

/// Secondes avant de redemander ce que le comparateur n'a pas pu donner ; 0 s'il répond.
pub fn reprise() -> u64 {
    let (fin, t) = (REPRISE_A.load(Ordering::Relaxed), secondes());
    if t >= fin + MARGE_REPRISE { 0 } else { fin.saturating_sub(t).max(1) }
}

fn prevoir_reprise(dans: u64) {
    REPRISE_A.fetch_max(secondes() + dans, Ordering::Relaxed);
}

/// Le comparateur est-il en pause (refus récent) ?
fn en_pause() -> bool {
    secondes() < PAUSE_JUSQUA.load(Ordering::Relaxed)
}

/// 🔑 **CHAQUE ÉCHEC DU COMPARATEUR LAISSE UNE LIGNE DANS `torii.log`.** Sans elle, une
/// Boutique vide ne disait rien : saturation de la clé partagée, limite du proxy, panne
/// d'ITAD ou réseau coupé se ressemblaient toutes, et le journal n'en gardait aucune trace
/// (le message partait sur la console, qu'une version installée n'a pas).
///
/// Les pannes autres qu'un refus se répètent à chaque appel tant qu'elles durent (réseau
/// coupé : tous les rayons échouent ensemble) : une ligne par minute au plus, avec le
/// nombre d'échecs tus depuis la précédente.
static PANNE_NOTEE: AtomicU64 = AtomicU64::new(0);
static PANNES_TUES: AtomicU64 = AtomicU64::new(0);

/// L'endpoint d'un appel, sans ses paramètres : ceux de la recherche contiennent le texte
/// tapé, qui n'a rien à faire dans un journal destiné à être envoyé pour un diagnostic.
fn endpoint(path: &str) -> &str {
    path.split('?').next().unwrap_or(path)
}

/// Qui a refusé : le proxy (limite par adresse IP, réponse en texte qu'il rédige
/// lui-même, cf. `tropDeRequetes` dans `proxy/src/worker.js`) ou ITAD (quota de la clé
/// partagée, réponse relayée telle quelle).
fn origine_du_refus(corps: &str) -> &'static str {
    if corps.contains("trop de requêtes") {
        "limite du proxy pour cette adresse IP"
    } else {
        "quota de la clé ITAD partagée"
    }
}

/// Dernier refus noté au journal.
static REFUS_NOTE: AtomicU64 = AtomicU64::new(0);

/// Note un échec dans le journal. Un refus « trop de requêtes » met en plus le
/// comparateur en pause : plus d'appel avant la fin.
///
/// Sauf si le proxy tient la pause lui-même (`x-torii-reprise`) : il n'appelle alors plus ITAD, et
/// il a peut-être de quoi répondre aux questions suivantes.
fn noter_echec(e: ureq::Error, path: &str) {
    match e {
        ureq::Error::Status(429, reponse) => {
            let duree = reponse
                .header("retry-after")
                .and_then(|v| v.trim().parse::<u64>().ok())
                .unwrap_or(PAUSE_DEFAUT)
                .clamp(10, 600);
            // Les appels partis en même temps reviennent refusés ensemble : une ligne
            // pour la pause, pas une par rayon.
            let deja = secondes() < REFUS_NOTE.load(Ordering::Relaxed) + PAUSE_DEFAUT;
            if reponse.header("x-torii-reprise").is_none() {
                PAUSE_JUSQUA.store(secondes() + duree, Ordering::Relaxed);
            }
            prevoir_reprise(duree);
            if !deja {
                REFUS_NOTE.store(secondes(), Ordering::Relaxed);
                let corps = reponse.into_string().unwrap_or_default();
                let extrait: String = corps.chars().take(160).collect();
                crate::journal::noter(
                    "AVERT",
                    &format!(
                        "comparateur saturé (429, {}) sur {} : pause de {duree} s ; réponse : {}",
                        origine_du_refus(&corps),
                        endpoint(path),
                        extrait.trim()
                    ),
                );
            }
        }
        ureq::Error::Status(code, _) => noter_panne(&format!("HTTP {code} sur {}", endpoint(path))),
        ureq::Error::Transport(t) => noter_panne(&format!("injoignable sur {} : {t}", endpoint(path))),
    }
}

/// Note une panne, une ligne par minute au plus (cf. [`PANNE_NOTEE`]).
fn noter_panne(quoi: &str) {
    prevoir_reprise(PAUSE_DEFAUT);
    let maintenant = secondes();
    let derniere = PANNE_NOTEE.load(Ordering::Relaxed);
    if maintenant < derniere + 60 {
        PANNES_TUES.fetch_add(1, Ordering::Relaxed);
        return;
    }
    PANNE_NOTEE.store(maintenant, Ordering::Relaxed);
    let tues = PANNES_TUES.swap(0, Ordering::Relaxed);
    let suite = if tues > 0 { format!(" ({tues} autres échecs dans la minute précédente)") } else { String::new() };
    crate::journal::noter("ERREUR", &format!("comparateur : {quoi}{suite}"));
}

/// Lit le JSON d'une réponse réussie ; une réponse illisible est une panne comme une autre.
///
/// Le proxy signale une réponse de secours par l'heure de son relevé : les jeux qu'elle porte
/// sont datés, et l'interface le dira.
fn lire(r: ureq::Response, path: &str) -> Option<Value> {
    let entete = |nom: &str| r.header(nom).and_then(|v| v.trim().parse::<u64>().ok());
    let releve = entete("x-torii-releve");
    let reprise = entete("x-torii-reprise");
    match r.into_json::<Value>() {
        Ok(mut v) => {
            if let Some(at) = releve {
                secours::marquer(&mut v, at);
                prevoir_reprise(reprise.unwrap_or(PAUSE_DEFAUT).clamp(10, 600));
            }
            Some(v)
        }
        Err(e) => {
            noter_panne(&format!("réponse illisible sur {} : {e}", endpoint(path)));
            None
        }
    }
}

/// `None` : le comparateur n'a pas répondu, et on n'a rien de récent à la place.
pub(super) fn get_json(path: &str) -> Option<Value> {
    if en_pause() {
        return secours::derniere_reponse(path);
    }
    let reponse = match ureq::get(&format!("{PROXY}/{path}")).timeout(Duration::from_secs(15)).call() {
        Ok(r) => lire(r, path),
        Err(e) => {
            noter_echec(e, path);
            None
        }
    };
    match reponse {
        Some(v) => {
            secours::noter_reponse(path, &v);
            Some(v)
        }
        None => secours::derniere_reponse(path),
    }
}

/// ⚠️ Pour les prix, passer par [`prix`], qui ressert les récents et les derniers connus.
pub(super) fn post_json(path: &str, body: &Value) -> Option<Value> {
    if en_pause() {
        return None;
    }
    match ureq::post(&format!("{PROXY}/{path}"))
        .timeout(Duration::from_secs(15))
        .set("Content-Type", "application/json")
        .send_string(&body.to_string())
    {
        Ok(r) => lire(r, path),
        Err(e) => {
            noter_echec(e, path);
            None
        }
    }
}

/// Jeux par appel de prix : la limite d'ITAD.
const TRANCHE_PRIX: usize = 200;

/// Les entrées `games/prices/v3` de ces jeux (offres et plus bas historiques), sans ordre. Un
/// jeu sans entrée n'a aucune offre, ou n'a pas pu être demandé.
///
/// 🔑 LE SEUL CHEMIN VERS LES PRIX. Un jeu relevé il y a moins de cinq minutes n'est pas
/// redemandé, et un refus du comparateur ressort les derniers prix connus, datés
/// (`metadata::secours`).
fn prix(ids: &[String]) -> Vec<Value> {
    let chemin = chemin_prix();
    let mut uniques: Vec<String> = ids.iter().filter(|i| !i.is_empty()).cloned().collect();
    uniques.sort_unstable();
    uniques.dedup();
    let (mut entrees, a_demander) = secours::prix_frais(&chemin, &uniques);
    for tranche in a_demander.chunks(TRANCHE_PRIX) {
        match post_json(&chemin, &json!(tranche)) {
            Some(Value::Array(recues)) => {
                secours::noter_prix(&chemin, &recues);
                // Un secours du proxy peut être plus vieux que ce qu'on a déjà ici.
                if recues.iter().any(|e| secours::releve(e).is_some()) {
                    entrees.extend(secours::derniers_prix(&chemin, tranche));
                } else {
                    entrees.extend(recues);
                }
            }
            _ => entrees.extend(secours::derniers_prix(&chemin, tranche)),
        }
    }
    entrees
}

/// Les mêmes, rangées par identifiant.
pub(super) fn prix_par_id(ids: &[String]) -> HashMap<String, Value> {
    prix(ids).into_iter().filter_map(|e| Some((e["id"].as_str()?.to_string(), e))).collect()
}

/// Lit un nombre qu'il soit encodé en JSON number ou en chaîne.
pub(super) fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

/// Nom de la boutique d'une offre ITAD.
fn shop_of(deal: &Value) -> &str {
    deal["shop"]["name"].as_str().unwrap_or_default()
}

/// Une offre est retenue si sa boutique n'est pas masquée par l'utilisateur.
/// 🔑 Le choix de la « meilleure offre » se fait ICI, côté Rust : la vitrine, la
/// recherche et la wishlist ne renvoient qu'UN prix par jeu, donc le front n'a aucun
/// moyen de re-choisir. Sans ce filtre, un revendeur masqué continuait d'apparaître
/// comme meilleur prix partout sauf sur la fiche produit.
fn allowed(deal: &Value, excluded: &HashSet<String>) -> bool {
    excluded.is_empty() || !excluded.contains(shop_of(deal))
}

/// Meilleure offre (prix mini) d'une entrée `games/prices/v3`, hors revendeurs masqués.
pub(super) fn cheapest<'a>(entry: &'a Value, excluded: &HashSet<String>) -> Option<&'a Value> {
    entry["deals"]
        .as_array()?
        .iter()
        .filter(|d| allowed(d, excluded))
        .min_by(|a, b| {
            num(&a["price"]["amount"])
                .unwrap_or(f64::MAX)
                .partial_cmp(&num(&b["price"]["amount"]).unwrap_or(f64::MAX))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
}

/// La devise d'un montant ITAD (`{ amount, amountInt, currency }`), vide si absente.
pub(super) fn devise(montant: &Value) -> String {
    montant["currency"].as_str().unwrap_or_default().to_string()
}

/// Drapeau d'une offre ITAD : `H` = au plus bas historique, `N` = nouveau plus bas.
///
/// ⚠️ Seulement s'il y a une remise. Un jeu qui vient de sortir est « au plus bas
/// historique » à plein tarif — il n'a jamais coûté moins cher — et ITAD le marque `H` :
/// mesuré sur Call of Duty à 69,99 €, -0 %. Afficher « plus bas historique » sur un prix
/// de lancement serait vrai et parfaitement trompeur.
pub(super) fn est_record(deal: &Value) -> bool {
    matches!(deal["flag"].as_str(), Some("H" | "N")) && num(&deal["cut"]).unwrap_or(0.0) > 0.0
}

/// Fin annoncée d'une offre ITAD, si le vendeur la donne.
pub(super) fn fin_offre(deal: &Value) -> Option<String> {
    deal["expiry"].as_str().filter(|s| !s.is_empty()).map(String::from)
}

/// Applique une offre à un item de grille (vitrine / recherche).
fn apply_deal(item: &mut StoreItem, deal: &Value) -> bool {
    let Some(price) = num(&deal["price"]["amount"]) else {
        return false;
    };
    item.price = Some(price);
    item.normal_price = Some(num(&deal["regular"]["amount"]).unwrap_or(price));
    item.currency = devise(&deal["price"]);
    item.savings = num(&deal["cut"]).unwrap_or(0.0).round() as u32;
    item.store_name = shop_of(deal).to_string();
    item.buy_url = deal["url"].as_str().unwrap_or_default().to_string();
    item.record = est_record(deal);
    item.expiry = fin_offre(deal);
    true
}

/// Traduit un critère de tri de la vitrine en `sort` ITAD.
fn sort_param(sort: &str) -> &'static str {
    match sort {
        "savings" => "-cut",
        "price" => "price",
        "recent" => "-time",
        "rating" => "-rating",
        _ => "-trending", // « mises en avant » par défaut
    }
}

/// Construit un `StoreItem` depuis un objet deal ITAD (`/deals/v2` `list[]`).
fn item_from_deal(it: &Value) -> Option<StoreItem> {
    // Le prix/la boutique sont sous `deal` ; certains champs (assets) au niveau du jeu.
    let deal = it.get("deal").unwrap_or(it);
    let price = num(&deal["price"]["amount"])?;
    let regular = num(&deal["regular"]["amount"]).unwrap_or(price);
    Some(StoreItem {
        game_id: it["id"].as_str()?.to_string(),
        title: it["title"].as_str()?.to_string(),
        cover_url: it["assets"]["boxart"].as_str().map(String::from),
        price: Some(price),
        normal_price: Some(regular),
        currency: devise(&deal["price"]),
        savings: num(&deal["cut"]).unwrap_or(0.0).round() as u32,
        store_name: deal["shop"]["name"].as_str().unwrap_or_default().to_string(),
        buy_url: deal["url"].as_str().unwrap_or_default().to_string(),
        banner_url: it["assets"]["banner600"].as_str().map(String::from),
        record: est_record(deal),
        expiry: fin_offre(deal),
        sortie: None,
        releve: secours::releve(it),
    })
}

/// Vitrine : une page de jeux mis en avant / en promo, selon le tri choisi. Prix EUR.
/// Les offres des revendeurs masqués sont remplacées par la meilleure offre autorisée
/// du même jeu (cf. `reprice_excluded`).
pub fn deals(page: u32, sort: &str, excluded: &HashSet<String>) -> Vec<StoreItem> {
    let offset = page * PAGE_SIZE;
    let path = format!(
        "deals/v2?country={}&offset={offset}&limit={PAGE_SIZE}&sort={}",
        crate::locale::region(),
        sort_param(sort)
    );
    let Some(root) = get_json(&path) else {
        return Vec::new();
    };
    // Réponse : { list: [...] } (ou tableau nu selon versions).
    let list = root
        .get("list")
        .and_then(Value::as_array)
        .or_else(|| root.as_array())
        .cloned()
        .unwrap_or_default();
    let mut items: Vec<StoreItem> = list
        .iter()
        .filter(|it| it["type"].as_str() != Some("dlc")) // jeux/éditions, pas les DLC
        .filter_map(item_from_deal)
        .collect();
    reprice_excluded(&mut items, excluded);
    items
}

/// Jeux offerts en ce moment : la vitrine triée par prix croissant commence par les
/// offres à 0 €. On ne garde que les **jeux** (`type: "game"`) : la même tête de liste
/// contient des DLC, des bandes-son et des démos à 0 € (`type` `dlc` ou nul), qui ne
/// sont pas des cadeaux au sens où l'entend un joueur. Un vendeur masqué n'est pas
/// re-tarifé ici : un jeu offert ailleurs que chez lui serait de toute façon dans la
/// liste sous l'autre vendeur.
pub fn giveaways(excluded: &HashSet<String>) -> Vec<StoreItem> {
    let path = format!(
        "deals/v2?country={}&offset=0&limit=60&sort=price",
        crate::locale::region()
    );
    let list = get_json(&path)
        .and_then(|root| root.get("list").and_then(Value::as_array).cloned())
        .unwrap_or_default();
    lire_cadeaux(&list, excluded)
}

fn lire_cadeaux(list: &[Value], excluded: &HashSet<String>) -> Vec<StoreItem> {
    list.iter()
        .filter(|it| it["type"].as_str() == Some("game"))
        .filter_map(item_from_deal)
        .filter(|it| {
            it.price == Some(0.0)
                && it.normal_price.is_some_and(|p| p > 0.0)
                && !excluded.contains(&it.store_name)
        })
        .take(8)
        .collect()
}

/// La vitrine ITAD impose UNE offre par jeu : si elle vient d'un revendeur masqué, on
/// redemande toutes les offres de ces jeux (un seul appel groupé) et on retient la
/// meilleure offre autorisée. Un jeu qui n'a plus aucune offre visible sort de la liste.
fn reprice_excluded(items: &mut Vec<StoreItem>, excluded: &HashSet<String>) {
    if excluded.is_empty() {
        return;
    }
    let ids: Vec<String> = items
        .iter()
        .filter(|i| excluded.contains(&i.store_name))
        .map(|i| i.game_id.clone())
        .collect();
    if ids.is_empty() {
        return;
    }
    let entries = prix_par_id(&ids);

    items.retain_mut(|item| {
        if !excluded.contains(&item.store_name) {
            return true;
        }
        let Some(entree) = entries.get(&item.game_id) else { return false };
        item.releve = secours::releve(entree);
        match cheapest(entree, excluded) {
            Some(deal) => apply_deal(item, deal),
            None => false, // plus que des revendeurs masqués : on retire le jeu
        }
    });
}

/// Autocomplétion : suggestions de jeux au fil de la frappe (titre + jaquette),
/// **sans** récupérer les prix → un seul appel léger, adapté à chaque frappe.
pub fn suggest(query: &str) -> Vec<Suggestion> {
    let q = query.trim();
    if q.len() < 2 {
        return Vec::new();
    }
    let found = get_json(&format!("games/search/v1?title={}", urlencode(q)));
    let games = found
        .as_ref()
        .and_then(|v| v.get("results").and_then(Value::as_array).or_else(|| v.as_array()))
        .cloned()
        .unwrap_or_default();
    games
        .iter()
        .filter(|g| g["type"].as_str() != Some("dlc"))
        .filter_map(|g| {
            Some(Suggestion {
                game_id: g["id"].as_str()?.to_string(),
                title: g["title"].as_str()?.to_string(),
                cover_url: g["assets"]["boxart"].as_str().map(String::from),
            })
        })
        .take(8)
        .collect()
}

/// Recherche de jeux par titre : ids via `search`, puis meilleur prix via `prices`
/// (hors revendeurs masqués par l'utilisateur).
pub fn search(query: &str, excluded: &HashSet<String>) -> Vec<StoreItem> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }
    let found = get_json(&format!("games/search/v1?title={}", urlencode(q)));
    let games = found
        .as_ref()
        .and_then(|v| v.get("results").and_then(Value::as_array).or_else(|| v.as_array()))
        .cloned()
        .unwrap_or_default();

    // On écarte les DLC (on garde jeux + éditions/« package ») et on limite le nombre.
    let kept: Vec<&Value> = games
        .iter()
        .filter(|g| g["type"].as_str() != Some("dlc"))
        .take(24)
        .collect();
    let ids: Vec<String> = kept
        .iter()
        .filter_map(|g| g["id"].as_str().map(String::from))
        .collect();
    if ids.is_empty() {
        return Vec::new();
    }
    // Prix courants (meilleure offre par jeu) en un seul appel.
    let mut items = resultats_recherche(&kept, &prix(&ids), excluded);
    dater_les_jeux_sans_offre(&mut items);
    items
}

/// Au plus autant de jeux sans offre datés par recherche (les plus pertinents) : chacun
/// coûte un appel au comparateur (`games/info`, gardé 6 h par le proxy), dont la clé est
/// partagée par tous les joueurs et sature vite (voir `store/src/itad.js`).
const MAX_DATES: usize = 3;

/// Donne leur sortie annoncée aux jeux sans offre qui ne sont pas encore sortis.
///
/// 🔑 Le comparateur ne date pas un jeu à venir (`releaseDate` nul pour « Judas »,
/// 05/12/2026) : on lui demande seulement son appid Steam, et Steam donne la date, en un
/// seul appel pour tous.
fn dater_les_jeux_sans_offre(items: &mut [StoreItem]) {
    let a_dater: Vec<usize> = (0..items.len()).filter(|&i| items[i].price.is_none()).take(MAX_DATES).collect();
    if a_dater.is_empty() {
        return;
    }
    let appids: Vec<Option<u64>> = std::thread::scope(|s| {
        let fils: Vec<_> = a_dater
            .iter()
            .map(|&i| {
                let id = items[i].game_id.clone();
                s.spawn(move || steam_appid_for(&id))
            })
            .collect();
        fils.into_iter().map(|f| f.join().ok().flatten()).collect()
    });
    let connus: Vec<u64> = appids.iter().flatten().copied().collect();
    let sorties = super::vitrine::sorties(&connus);
    for (&i, appid) in a_dater.iter().zip(appids) {
        items[i].sortie = appid.and_then(|a| sorties.get(&a)).filter(|s| s.coming_soon).cloned();
    }
}

/// Les cartes de la recherche, dans l'ordre de pertinence du comparateur, chacune avec sa
/// meilleure offre autorisée.
///
/// 🔑 Un jeu qu'AUCUNE boutique ne vend reste dans les résultats, sans prix : c'est le cas de
/// tout jeu pas encore sorti. Le filtrer le rendait introuvable, et donc impossible à mettre
/// en wishlist. Un jeu vendu seulement par des revendeurs masqués, lui, sort de la liste
/// comme avant : l'y laisser en « Aucune offre » noyait la recherche (essai « judas » : 7
/// livres numériques sur 9 résultats).
fn resultats_recherche(
    kept: &[&Value],
    prices: &[Value],
    excluded: &HashSet<String>,
) -> Vec<StoreItem> {
    let par_id: HashMap<&str, &Value> = prices
        .iter()
        .filter_map(|e| Some((e["id"].as_str()?, e)))
        .collect();
    kept.iter()
        .filter_map(|g| {
            let id = g["id"].as_str()?;
            let mut item = StoreItem {
                game_id: id.to_string(),
                title: g["title"].as_str()?.to_string(),
                cover_url: g["assets"]["boxart"].as_str().map(String::from),
                ..Default::default()
            };
            let entree = par_id.get(id);
            item.releve = entree.and_then(|e| secours::releve(e));
            match entree.and_then(|e| cheapest(e, excluded)) {
                Some(best) => {
                    apply_deal(&mut item, best);
                }
                None if entree.is_some_and(|e| e["deals"].as_array().is_some_and(|d| !d.is_empty())) => {
                    return None; // des offres, mais toutes chez des revendeurs masqués
                }
                None => {}
            }
            Some(item)
        })
        .collect()
}

/// Fiche produit : comparatif multi-boutiques (ITAD) + plus bas historique + IGDB + IG
/// + fiche Steam (captures, langues, configuration, fonctionnalités…).
///
/// 🔑 Une fois le titre et l'appid connus (`games/info/v2`), tout le reste part EN
/// PARALLÈLE : prix, Instant Gaming, IGDB, description traduite, fiche Steam. En série,
/// la fiche additionnait les allers-retours ; elle n'attend plus que le plus lent.
pub fn game(game_id: &str, config_dir: &Path) -> Option<StoreGame> {
    // 1. Infos jeu (titre, appid Steam, jaquette, notes, joueurs, sortie, studios).
    let info = get_json(&format!("games/info/v2?id={}", urlencode(game_id)))?;
    let title = info["title"].as_str()?.to_string();
    let app_id = info["appid"].as_u64();
    let steam_app_id = app_id.map(|a| a.to_string());
    let boxart = info["assets"]["boxart"].as_str().map(String::from);

    let dto = match &steam_app_id {
        Some(appid) => GameDto {
            id: format!("steam:{appid}"),
            platform: "steam".into(),
            title: title.clone(),
            ..Default::default()
        },
        None => GameDto {
            id: format!("store:{game_id}"),
            platform: "store".into(),
            title: title.clone(),
            ..Default::default()
        },
    };

    // 🔑 IGDB EST LE PLUS LENT, ET DE LOIN (1,1 à 1,8 s quand tout le reste tient en 0,3 à
    // 0,4 s, mesuré le 20/12/2026 sur huit jeux). Or un jeu vendu sur Steam a déjà tout ce qui
    // se lit : textes, captures, vidéos. La fiche part donc sans l'attendre, et l'interface
    // demande le reste à [`complement`]. Ailleurs que sur Steam, IGDB est la seule source.
    let su = super::igdb::deja_su(&dto.id, config_dir);
    let a_completer = su.is_none() && app_id.is_some();

    // 2. Tout le reste, en parallèle.
    let (entry, ig, igdb, description_traduite, steam) = std::thread::scope(|s| {
        // Prix par boutique (comparatif) + plus bas historiques, en un seul appel.
        let prix = s.spawn(|| prix(&[game_id.to_string()]).into_iter().next());
        // Instant Gaming (prix EUR natif, absent d'ITAD) — best-effort scrape.
        //
        // ⚠️ ZONE EURO SEULEMENT. Ce revendeur n'affiche que des euros, sans équivalent
        // local. Hors zone euro, sa ligne se retrouverait au milieu de prix en livres ou en
        // dollars sans qu'on puisse la comparer à rien — alors que comparer est exactement
        // ce qu'on vient faire ici. L'interface explique l'absence (`prix.revendeurIndisponible`)
        // plutôt que de laisser croire à une panne.
        let ig = s.spawn(|| {
            crate::locale::zone_euro()
                .then(|| super::instant_gaming::price(&title, app_id))
                .flatten()
        });
        // Enrichissement descriptif via IGDB (cache disque partagé).
        let igdb = s.spawn(|| match su {
            Some(meta) => meta,
            None if a_completer => None,
            None => demander_igdb(&dto, config_dir),
        });
        // Description dans la langue de l'interface quand le jeu est identifié sur Steam.
        //
        // 🔑 IGDB ne localise rien : sa description est en anglais, toujours. Pour un jeu
        // portant un appid, `enrich_one` sait aller chercher la version française — et il
        // **partage le cache disque de la bibliothèque**, donc un jeu déjà possédé ne coûte
        // aucune requête, et consulter une fiche de la vitrine réchauffe le cache pour le
        // jour où on l'achètera.
        //
        // Le **genre** n'est volontairement PAS remplacé : celui d'IGDB est déjà traduit
        // (`igdb::genre_fr`) et c'est lui qui sert de clé au filtre par catégorie de la
        // bibliothèque. Prendre celui de Steam ici ferait dire deux choses différentes au
        // même jeu selon l'écran.
        let traduite = s.spawn(|| {
            let appid = steam_app_id.as_ref()?;
            let meta = super::enrich_one(
                &GameDto {
                    id: format!("steam:{appid}"),
                    platform: "steam".into(),
                    launch_target: appid.clone(),
                    title: title.clone(),
                    ..Default::default()
                },
                config_dir,
            );
            meta.localized.then_some(meta.description).flatten()
        });
        // Fiche Steam : captures, aperçu vidéo, langues, configuration… (sans clé).
        let steam = s.spawn(|| app_id.and_then(|a| super::fiche::fiche(a, config_dir)));
        (
            prix.join().ok().flatten(),
            ig.join().ok().flatten(),
            igdb.join().ok().flatten(),
            traduite.join().ok().flatten(),
            steam.join().ok().flatten(),
        )
    });

    let mut prices: Vec<StorePrice> = entry
        .as_ref()
        .and_then(|e| e["deals"].as_array())
        .map(|deals| deals.iter().filter_map(offre_fiche).collect())
        .unwrap_or_default();

    if let Some(ig) = ig {
        prices.push(StorePrice {
            store_name: "Instant Gaming".into(),
            price: ig.price,
            retail_price: if ig.savings > 0 {
                (ig.price / (1.0 - ig.savings as f64 / 100.0) * 100.0).round() / 100.0
            } else {
                ig.price
            },
            // Instant Gaming ne vend qu'en euros — et n'est proposé qu'en zone euro.
            currency: "EUR".into(),
            savings: ig.savings,
            buy_url: ig.url,
            available: ig.available,
            drm: Vec::new(),
            expiry: None,
            voucher: None,
        });
    }
    prices.sort_by(|a, b| a.price.partial_cmp(&b.price).unwrap_or(std::cmp::Ordering::Equal));

    // 3. Plus bas historiques (tous temps, 1 an, 3 mois), fournis par la réponse prices.
    let bas = |periode: &str| entry.as_ref().and_then(|e| num(&e["historyLow"][periode]["amount"]));
    let currency = entry
        .as_ref()
        .map(|e| devise(&e["historyLow"]["all"]))
        .unwrap_or_default();

    let mut out = StoreGame {
        game_id: game_id.to_string(),
        title: title.clone(),
        cover_url: boxart,
        hero_url: None,
        app_id,
        release_date: info["releaseDate"].as_str().map(String::from),
        developers: noms(&info["developers"]),
        publishers: noms(&info["publishers"]),
        reviews: notes(&info["reviews"]),
        players_day: info["players"]["day"].as_u64().filter(|n| *n > 0),
        players_peak: info["players"]["peak"].as_u64().filter(|n| *n > 0),
        waitlisted: info["stats"]["waitlisted"].as_u64().filter(|n| *n > 0),
        cheapest_ever: bas("all"),
        low_1y: bas("y1"),
        low_3m: bas("m3"),
        currency,
        releve: entry.as_ref().and_then(secours::releve),
        prices,
        steam,
        a_completer,
        ..Default::default()
    };

    // 4. Descriptif IGDB, puis description traduite si Steam l'a.
    if let Some(meta) = igdb {
        out.description = meta.description;
        out.hero_url = meta.hero_url;
        out.genre = meta.genre;
        out.developer = meta.developer;
        out.year = meta.year;
        out.screenshots = meta.screenshots;
        if out.cover_url.is_none() {
            out.cover_url = meta.cover_url;
        }
    }
    if description_traduite.is_some() {
        out.description = description_traduite;
    }

    // 5. Repli visuel via le CDN Steam si appid connu. La bannière, elle, attend IGDB : montrer
    //    celle de Steam d'abord la ferait changer sous les yeux une demi-seconde plus tard.
    if let Some(appid) = app_id {
        if out.hero_url.is_none() && !a_completer {
            out.hero_url = Some(banniere_steam(appid));
        }
        if out.cover_url.is_none() {
            out.cover_url = Some(format!("{CDN_STEAM}/{appid}/library_600x900.jpg"));
        }
    }

    Some(out)
}

fn banniere_steam(appid: u64) -> String {
    format!("{CDN_STEAM}/{appid}/library_hero.jpg")
}

fn demander_igdb(dto: &GameDto, config_dir: &Path) -> Option<super::igdb::IgdbMeta> {
    super::igdb::fill_metadata(std::slice::from_ref(dto), config_dir, |_| {})
        .into_iter()
        .next()
        .map(|(_, meta)| meta)
}

/// Ce qu'IGDB ajoute à une fiche partie sans l'attendre ([`StoreGame::a_completer`]). Porte
/// toujours une bannière, celle de Steam à défaut.
pub fn complement(appid: u64, title: &str, config_dir: &Path) -> super::igdb::IgdbMeta {
    let dto = GameDto {
        id: format!("steam:{appid}"),
        platform: "steam".into(),
        title: title.to_string(),
        ..Default::default()
    };
    let mut meta = demander_igdb(&dto, config_dir).unwrap_or_default();
    meta.hero_url.get_or_insert_with(|| banniere_steam(appid));
    meta
}

/// Une ligne du comparatif de la fiche, depuis une offre `games/prices/v3`.
fn offre_fiche(d: &Value) -> Option<StorePrice> {
    let price = num(&d["price"]["amount"])?;
    Some(StorePrice {
        store_name: d["shop"]["name"].as_str().unwrap_or_default().to_string(),
        price,
        retail_price: num(&d["regular"]["amount"]).unwrap_or(price),
        currency: devise(&d["price"]),
        savings: num(&d["cut"]).unwrap_or(0.0).round() as u32,
        buy_url: d["url"].as_str().unwrap_or_default().to_string(),
        available: true, // offres ITAD = deals en cours
        drm: noms(&d["drm"]),
        expiry: fin_offre(d),
        voucher: d["voucher"].as_str().filter(|v| !v.is_empty()).map(String::from),
    })
}

/// Les `name` d'une liste d'objets ITAD (`developers`, `publishers`, `drm`).
fn noms(liste: &Value) -> Vec<String> {
    liste
        .as_array()
        .map(|l| l.iter().filter_map(|x| x["name"].as_str().map(String::from)).collect())
        .unwrap_or_default()
}

/// Notes retenues pour la fiche : Steam, Metacritic (critiques) et OpenCritic. La note
/// des joueurs de Metacritic est écartée : elle double celle de Steam, en moins fiable.
fn notes(reviews: &Value) -> Vec<StoreReview> {
    reviews
        .as_array()
        .map(|l| {
            l.iter()
                .filter_map(|r| {
                    let source = r["source"].as_str()?;
                    matches!(source, "Steam" | "Metascore" | "OpenCritic").then(|| StoreReview {
                        source: source.to_string(),
                        score: num(&r["score"]).unwrap_or(0.0).round() as u32,
                        count: r["count"].as_u64().unwrap_or(0),
                        url: r["url"].as_str().filter(|u| u.starts_with("https://")).map(String::from),
                    })
                })
                .filter(|r| r.score > 0)
                .collect()
        })
        .unwrap_or_default()
}

// --- Wishlist Steam enrichie de prix (ITAD) -----------------------------------

/// Un jeu de la wishlist Steam, avec son meilleur prix actuel et son plus bas historique.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct WishlistItem {
    pub app_id: u64,
    /// Identifiant ITAD (pour ouvrir la fiche produit) ; vide si non trouvé sur ITAD.
    pub game_id: String,
    pub title: String,
    /// Jaquette portrait Steam CDN (capsule officielle) quand l'appid est connu.
    /// ⚠️ Toutes les fiches Steam n'ont PAS de `library_600x900` : l'URL peut donner
    /// un 404, d'où la jaquette de repli ci-dessous.
    pub cover_url: String,
    /// Jaquette de repli (boxart ITAD), utilisée par le front si `cover_url` échoue.
    /// C'est ce qui manquait : sans elle, un jeu sans capsule Steam n'affichait qu'un
    /// dégradé dans la wishlist alors que sa fiche produit, elle, avait un visuel.
    pub cover_fallback_url: Option<String>,
    /// Meilleur prix actuel, `None` si aucune offre / non résolu.
    pub price: Option<f64>,
    /// Devise des montants ci-dessus (`EUR`, `USD`…), telle que renvoyée avec eux.
    ///
    /// 🔑 Lue dans la réponse, jamais supposée : c'est le pays interrogé qui la décide
    /// (`locale::region`), et l'interface ne formate plus un prix sans elle — un montant
    /// américain affiché « 59,99 € » serait un chiffre faux, pas une approximation.
    /// Vide si la source n'en a pas donné ; l'interface retombe alors sur la devise
    /// attendue pour la région.
    pub currency: String,
    pub normal_price: Option<f64>,
    pub savings: u32,
    pub store_name: String,
    pub buy_url: String,
    /// Plus bas prix historique, si connu (même devise que `price`).
    pub history_low: Option<f64>,
    /// Heure du relevé, si c'est le dernier prix connu (voir `StoreItem::releve`).
    pub releve: Option<u64>,
}

/// Un jeu suivi dans Torii, Steam ou non : id ITAD, appid éventuel (0 sinon), titre, jaquette.
pub type JeuSuivi = (String, u64, String, Option<String>);

const CDN_STEAM: &str = "https://cdn.cloudflare.steamstatic.com/steam/apps";

/// La wishlist enrichie de prix : celle de Steam (dans l'ordre de Steam), puis les jeux suivis
/// dans Torii, rendues à part.
///
/// 🔑 **DEUX APPELS AU COMPARATEUR, QUELLE QUE SOIT SA TAILLE** (ou presque : 200 prix par
/// appel) : les identifiants qui manquent au cache (`vitrine::ids_itad`), puis les prix de tous
/// les jeux ensemble. Il en fallait un PAR JEU pour l'identifiant et le titre, et la clé est
/// partagée par tous les utilisateurs : une wishlist de 70 jeux suffisait à la saturer. Le
/// titre et la jaquette viennent maintenant de Steam (`fiches_wishlist`).
pub fn wishlist(
    appids: &[u64],
    suivis: &[JeuSuivi],
    excluded: &HashSet<String>,
    dir: &Path,
) -> (Vec<WishlistItem>, Vec<WishlistItem>) {
    let (ids, fiches) = std::thread::scope(|s| {
        let fiches = s.spawn(|| fiches_wishlist::fiches(appids, dir));
        let ids = vitrine::ids_itad(appids, dir);
        (ids, fiches.join().unwrap_or_default())
    });
    let tous: Vec<String> = ids.values().chain(suivis.iter().map(|(id, ..)| id)).cloned().collect();
    let prix = prix_par_id(&tous);

    let steam = appids
        .iter()
        .map(|&app_id| {
            let game_id = ids.get(&app_id).cloned().unwrap_or_default();
            let fiche = fiches.get(&app_id).cloned().unwrap_or_default();
            let mut item = WishlistItem {
                app_id,
                // La capsule que Steam annonce ; à défaut l'adresse habituelle, que beaucoup de
                // jeux récents n'ont pas : le front bascule alors sur la jaquette d'ITAD.
                cover_url: fiche.jaquette.unwrap_or_else(|| format!("{CDN_STEAM}/{app_id}/library_600x900.jpg")),
                cover_fallback_url: (!game_id.is_empty())
                    .then(|| format!("https://assets.isthereanydeal.com/{game_id}/boxart.jpg")),
                title: fiche.titre,
                ..Default::default()
            };
            appliquer_prix_wishlist(&mut item, prix.get(&game_id), excluded);
            item.game_id = game_id;
            item
        })
        .collect();

    let suivis = suivis
        .iter()
        .map(|(id, app_id, title, cover)| {
            // Jeu aussi présent sur Steam : capsule officielle d'abord, jaquette mémorisée
            // (boxart ITAD) en repli. Sinon la jaquette mémorisée suffit.
            let capsule = (*app_id > 0).then(|| format!("{CDN_STEAM}/{app_id}/library_600x900.jpg"));
            let (cover_url, cover_fallback_url) = match capsule {
                Some(capsule) => (capsule, cover.clone()),
                None => (cover.clone().unwrap_or_default(), None),
            };
            let mut item = WishlistItem {
                app_id: *app_id,
                game_id: id.clone(),
                title: title.clone(),
                cover_url,
                cover_fallback_url,
                ..Default::default()
            };
            appliquer_prix_wishlist(&mut item, prix.get(id), excluded);
            item
        })
        .collect();
    (steam, suivis)
}

/// Meilleure offre autorisée et plus bas historique d'un jeu de la wishlist.
fn appliquer_prix_wishlist(item: &mut WishlistItem, entree: Option<&Value>, excluded: &HashSet<String>) {
    let Some(entree) = entree else { return };
    item.releve = secours::releve(entree);
    item.history_low = num(&entree["historyLow"]["all"]["amount"]);
    item.currency = devise(&entree["historyLow"]["all"]);
    let Some(offre) = cheapest(entree, excluded) else { return };
    let Some(p) = num(&offre["price"]["amount"]) else { return };
    item.price = Some(p);
    item.currency = devise(&offre["price"]);
    item.normal_price = Some(num(&offre["regular"]["amount"]).unwrap_or(p));
    item.savings = num(&offre["cut"]).unwrap_or(0.0).round() as u32;
    item.store_name = shop_of(offre).to_string();
    item.buy_url = offre["url"].as_str().unwrap_or_default().to_string();
}

/// Résout l'appid Steam d'un jeu depuis son id ITAD (via `games/info/v2`). None si le
/// jeu n'est pas sur Steam. Permet de pousser vers la wishlist Steam même depuis une carte.
pub fn steam_appid_for(itad_id: &str) -> Option<u64> {
    let info = get_json(&format!("games/info/v2?id={}", urlencode(itad_id)))?;
    info["appid"].as_u64()
}

/// Encodage minimal d'un paramètre de requête.
pub(super) fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    // Objet deal calqué sur `/deals/v2` list[] (prix EUR natif, boutique + lien fournis).
    #[test]
    fn parse_deal_item() {
        let it: Value = serde_json::from_str(
            r#"{"id":"018d9…uuid","slug":"elden-ring","title":"Elden Ring",
                "assets":{"boxart":"https://x/box.jpg"},
                "deal":{"shop":{"id":61,"name":"Steam"},"price":{"amount":31.99,"currency":"EUR"},
                        "regular":{"amount":59.99},"cut":47,"url":"https://store.steampowered.com/app/1245620"}}"#,
        )
        .unwrap();
        let s = item_from_deal(&it).unwrap();
        assert_eq!(s.game_id, "018d9…uuid");
        assert_eq!(s.title, "Elden Ring");
        assert_eq!(s.cover_url.as_deref(), Some("https://x/box.jpg"));
        assert_eq!(s.price, Some(31.99));
        assert_eq!(s.normal_price, Some(59.99));
        assert_eq!(s.savings, 47);
        assert_eq!(s.store_name, "Steam");
        assert!(s.buy_url.contains("steampowered"));
    }

    #[test]
    fn num_handles_string_or_number() {
        assert_eq!(num(&json!(9.99)), Some(9.99));
        assert_eq!(num(&json!("9.99")), Some(9.99));
        assert_eq!(num(&json!(null)), None);
    }

    /// Entrée `games/prices/v3` à trois offres, de la moins chère à la plus chère.
    fn prices_entry() -> Value {
        serde_json::from_str(
            r#"{"id":"g1","deals":[
                {"shop":{"name":"JoyBuggy"},"price":{"amount":9.99},"regular":{"amount":39.99},"cut":75,"url":"https://joy/1"},
                {"shop":{"name":"Fanatical"},"price":{"amount":12.49},"regular":{"amount":39.99},"cut":69,"url":"https://fana/1"},
                {"shop":{"name":"Steam"},"price":{"amount":19.99},"regular":{"amount":39.99},"cut":50,"url":"https://steam/1"}]}"#,
        )
        .unwrap()
    }

    /// Le revendeur masqué ne doit JAMAIS être retenu comme meilleure offre — c'est le
    /// choix fait ici qui alimente la vitrine, la recherche et la wishlist (un seul prix
    /// par jeu côté front, donc rien à re-filtrer là-bas).
    #[test]
    fn cheapest_skips_excluded_shops() {
        let entry = prices_entry();
        let none = HashSet::new();
        assert_eq!(shop_of(cheapest(&entry, &none).unwrap()), "JoyBuggy");

        let excluded: HashSet<String> = ["JoyBuggy".to_string()].into_iter().collect();
        assert_eq!(shop_of(cheapest(&entry, &excluded).unwrap()), "Fanatical");

        let excluded: HashSet<String> = ["JoyBuggy", "Fanatical"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let best = cheapest(&entry, &excluded).unwrap();
        assert_eq!(shop_of(best), "Steam");
        assert_eq!(num(&best["price"]["amount"]), Some(19.99));

        // Tout masqué : aucune offre retenue (le jeu sort de la grille).
        let excluded: HashSet<String> = ["JoyBuggy", "Fanatical", "Steam"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert!(cheapest(&entry, &excluded).is_none());
    }

    /// `apply_deal` remplace bien prix, remise, boutique et lien d'achat de l'item.
    #[test]
    fn apply_deal_rewrites_item() {
        let entry = prices_entry();
        let excluded: HashSet<String> = ["JoyBuggy".to_string()].into_iter().collect();
        let mut item = StoreItem {
            store_name: "JoyBuggy".into(),
            price: Some(9.99),
            normal_price: Some(39.99),
            savings: 75,
            buy_url: "https://joy/1".into(),
            ..Default::default()
        };
        assert!(apply_deal(&mut item, cheapest(&entry, &excluded).unwrap()));
        assert_eq!(item.store_name, "Fanatical");
        assert_eq!(item.price, Some(12.49));
        assert_eq!(item.savings, 69);
        assert_eq!(item.buy_url, "https://fana/1");
    }

    /// Un jeu pas encore sorti n'a aucune offre : il reste dans la recherche, sans prix, à
    /// sa place (« Judas », 05/12/2026 : trouvé par `search`, absent de `prices`).
    #[test]
    fn recherche_garde_les_jeux_sans_offre() {
        let trouves: Vec<Value> = serde_json::from_str(
            r#"[{"id":"a","type":"game","title":"Judas","assets":{"boxart":"https://x/j.jpg"}},
                {"id":"b","type":"game","title":"Judas Remastered","assets":{}}]"#,
        )
        .unwrap();
        let kept: Vec<&Value> = trouves.iter().collect();
        let mut b = prices_entry();
        b["id"] = json!("b");
        let items = resultats_recherche(&kept, &[b], &HashSet::new());
        assert_eq!(items.iter().map(|i| i.game_id.as_str()).collect::<Vec<_>>(), vec!["a", "b"]);
        assert_eq!(items[0].price, None);
        assert_eq!(items[0].title, "Judas");
        assert_eq!(items[0].cover_url.as_deref(), Some("https://x/j.jpg"));
        assert!(items[1].price.is_some());

        // Vendu seulement par des revendeurs masqués : écarté, comme avant.
        let tous: HashSet<String> = ["JoyBuggy", "Fanatical", "Steam", "GOG"].iter().map(|s| s.to_string()).collect();
        let mut b = prices_entry();
        b["id"] = json!("b");
        let items = resultats_recherche(&kept, &[b], &tous);
        assert_eq!(items.iter().map(|i| i.game_id.as_str()).collect::<Vec<_>>(), vec!["a"]);
    }

    /// Tête réelle de `deals/v2?sort=price` (22/10/2026, raccourcie) : seuls les JEUX à
    /// 0 € sont des cadeaux — pas la démo (`type` nul) ni le pack de skins (`dlc`).
    #[test]
    fn cadeaux_seulement_les_jeux_a_zero() {
        let list: Vec<Value> = serde_json::from_str(
            r#"[
              {"id":"a","title":"Sker Ritual","type":"game","assets":{"boxart":"https://x/a.jpg","banner600":"https://x/a6.jpg"},
               "deal":{"shop":{"name":"Epic Game Store"},"price":{"amount":0,"currency":"EUR"},"regular":{"amount":19.99},"cut":100,"flag":"N","expiry":"2026-10-29T16:00:00+01:00","url":"https://epic/a"}},
              {"id":"b","title":"Stellar End Demo Version","type":null,
               "deal":{"shop":{"name":"Humble Store"},"price":{"amount":0},"regular":{"amount":4.99},"cut":100,"url":"https://h/b"}},
              {"id":"c","title":"Squad Weapon Skins","type":"dlc",
               "deal":{"shop":{"name":"Steam"},"price":{"amount":0},"regular":{"amount":2.99},"cut":100,"url":"https://s/c"}},
              {"id":"d","title":"Pongo","type":"game",
               "deal":{"shop":{"name":"Dreamgame"},"price":{"amount":0.06},"regular":{"amount":0.79},"cut":92,"url":"https://d/d"}},
              {"id":"e","title":"Terraspace","type":"game",
               "deal":{"shop":{"name":"GOG"},"price":{"amount":0},"regular":{"amount":14.99},"cut":100,"url":"https://gog/e"}}
            ]"#,
        )
        .unwrap();
        let tous = lire_cadeaux(&list, &HashSet::new());
        assert_eq!(tous.iter().map(|i| i.title.as_str()).collect::<Vec<_>>(), vec!["Sker Ritual", "Terraspace"]);
        assert_eq!(tous[0].banner_url.as_deref(), Some("https://x/a6.jpg"));
        assert_eq!(tous[0].expiry.as_deref(), Some("2026-10-29T16:00:00+01:00"));
        assert!(tous[0].record);

        let sans_gog: HashSet<String> = ["GOG".to_string()].into_iter().collect();
        assert_eq!(lire_cadeaux(&list, &sans_gog).len(), 1);
    }

    /// Un 429 met le comparateur en pause : plus aucun appel ne part avant la fin.
    /// (Une autre erreur, elle, n'en déclenche pas : une panne réseau n'est pas un refus.)
    #[test]
    fn un_refus_met_le_comparateur_en_pause() {
        PAUSE_JUSQUA.store(0, Ordering::Relaxed);
        noter_echec(ureq::Error::Status(500, ureq::Response::new(500, "Erreur", "").unwrap()), "deals/v2");
        assert!(!en_pause());
        // Le proxy tient la pause : les autres questions peuvent encore lui être posées.
        let tenue = "HTTP/1.1 429 Refus\r\nretry-after: 45\r\nx-torii-reprise: 45\r\n\r\n";
        noter_echec(ureq::Error::Status(429, tenue.parse().unwrap()), "deals/v2");
        assert!(!en_pause());
        assert!(reprise() > 0);
        noter_echec(
            ureq::Error::Status(429, ureq::Response::new(429, "Too Many Requests", "").unwrap()),
            "deals/v2",
        );
        assert!(en_pause());
        let reste = PAUSE_JUSQUA.load(Ordering::Relaxed) - secondes();
        assert!((59..=60).contains(&reste), "pause par défaut de 60 s, reste {reste}");
        assert_eq!(get_json("deals/v2"), None, "aucun appel pendant la pause");
        assert!((59..=60).contains(&reprise()), "l'interface sait quand redemander");
        PAUSE_JUSQUA.store(0, Ordering::Relaxed);
    }

    /// Un prix de secours garde l'heure de son relevé jusqu'à la carte ; un prix du moment, aucune.
    #[test]
    fn un_prix_de_secours_dit_son_heure() {
        let mut item = WishlistItem::default();
        appliquer_prix_wishlist(&mut item, Some(&prices_entry()), &HashSet::new());
        assert_eq!((item.price, item.releve), (Some(9.99), None));

        let mut date = json!([prices_entry()]);
        secours::marquer(&mut date, 1_797_000_000);
        appliquer_prix_wishlist(&mut item, Some(&date[0]), &HashSet::new());
        assert_eq!(item.releve, Some(1_797_000_000));

        let mut vitrine = json!({ "list": [{ "id": "a", "title": "A", "deal": { "price": { "amount": 1 } } }] });
        secours::marquer(&mut vitrine, 1_797_000_000);
        assert_eq!(item_from_deal(&vitrine["list"][0]).unwrap().releve, Some(1_797_000_000));
    }

    /// Le journal dit qui a refusé, et ne garde jamais le texte d'une recherche.
    #[test]
    fn le_journal_nomme_le_refus_sans_le_texte_cherche() {
        assert_eq!(origine_du_refus("trop de requêtes, réessaie dans une minute"), "limite du proxy pour cette adresse IP");
        assert_eq!(origine_du_refus(r#"{"status_code":429,"reason_phrase":"Too Many Requests"}"#), "quota de la clé ITAD partagée");
        assert_eq!(endpoint("games/search/v1?title=mon%20jeu&results=20"), "games/search/v1");
        assert_eq!(endpoint("deals/v2"), "deals/v2");
    }

    #[test]
    fn sort_mapping() {
        assert_eq!(sort_param("savings"), "-cut");
        assert_eq!(sort_param("price"), "price");
        assert_eq!(sort_param("autre"), "-trending");
    }
}
