//! Les formules du Game Pass (Essential, Premium, Ultimate, PC) qui comprennent un jeu, pour
//! l'encart de la fiche de la Boutique. Le comparateur dit seulement « Game Pass » : la formule
//! vient de Microsoft, qui publie une liste de produits par formule, et du Microsoft Store pour
//! savoir quels produits sont ce jeu-là.
//!
//! Même calcul que `store/src/gamepass.js` pour la version web : les deux doivent rester
//! d'accord, en particulier sur `titre_normalise`, dont les cas de test sont communs.
//!
//! ⚠️ Ni l'une ni l'autre adresse n'est une API documentée : ce sont celles qu'utilise la page
//! du catalogue sur xbox.com (`xgpcatPopulate-2025.js`, objet `guidAmpt`). Si elles changent,
//! la fiche retombe simplement sur « Inclus dans le Game Pass », sans formule.
//!
//! Aucune clé ici : Microsoft est appelé directement, pas par le proxy. La fiche ne demande la
//! formule que d'un jeu que le comparateur a déjà dit dans le Game Pass.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Les listes de produits de chaque formule, du palier le plus bas au plus haut, puis le PC.
const LISTES: [(&str, &str); 4] = [
    ("essential", "34031711-5a70-4196-bab7-45757dc2294e"),
    ("premium", "09a72c0d-c466-426a-9580-b78955d8173a"),
    ("ultimate", "97c6c862-d28a-4907-a3d5-c401f2296a53"),
    ("pc", "609d944c-d395-4c0a-9ea4-e9f39b52c1ad"),
];

/// L'abonnement « PC Game Pass » au Microsoft Store, tel que le citent les licences des jeux.
const ABONNEMENT_PC: &str = "big:CFQ7TTC0KGQ8:";
/// Produits demandés par appel au Store.
const LOT_PRODUITS: usize = 20;

/// Les listes bougent quelques fois par mois, la réponse pour un titre aussi.
const DUREE_SECS: u64 = 24 * 3600;
const MAX_TITRE: usize = 120;

// --- Titres ---------------------------------------------------------------------------

/// Un titre réduit à ce qui désigne le jeu : sans accents ni marques déposées, sans l'édition
/// (« Édition standard », « : Voidheart Edition ») ni la plateforme (« for Windows »,
/// « (Game Preview) »). Hades et Hades II restent distincts ; la version console et la version
/// PC d'un même jeu, deux produits chez Microsoft, se rejoignent.
pub fn titre_normalise(titre: &str) -> String {
    // 1. Minuscules, sans accents ni marques déposées.
    let mut plie = String::with_capacity(titre.len());
    for c in titre.chars().flat_map(|c| c.to_lowercase()) {
        if matches!(c, '™' | '®' | '©') {
            continue;
        }
        match super::igdb::plier(c) {
            Some(ascii) => plie.push_str(ascii),
            None => plie.push(c),
        }
    }
    // 2. Les parenthèses de plateforme : « (Game Preview) », « (PC) », « (Windows) », « (Xbox One) ».
    let sans_plateforme = sans_parentheses_de_plateforme(&plie);
    // 3. Par segments (« : », « - » entouré d'espaces) : l'édition et tout ce qui la suit tombent.
    //    Une édition connue ne prend pas avec elle le nom qui la précède (« New Vegas Ultimate Edition »).
    let mut reste: Vec<String> = Vec::new();
    let edition = |m: &[String]| m.iter().any(|m| m == "edition" || m == "editions");
    for (i, segment) in segments(&sans_plateforme).iter().enumerate() {
        let m = mots(segment);
        if i == 0 || !edition(&m) {
            reste.extend(m);
            continue;
        }
        let court = sans_fin(m);
        if !edition(&court) {
            reste.extend(court);
        }
        break;
    }
    // 4. Les fins d'édition sans séparateur (« Standard Edition », « Édition standard »).
    sans_fin(reste).join(" ")
}

fn mots(texte: &str) -> Vec<String> {
    texte
        .split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit()))
        .filter(|m| !m.is_empty())
        .map(String::from)
        .collect()
}

fn est_plateforme(texte: &str) -> bool {
    matches!(texte, "game preview" | "pc" | "windows") || texte.starts_with("xbox")
}

fn sans_parentheses_de_plateforme(texte: &str) -> String {
    let c: Vec<char> = texte.chars().collect();
    let mut out = String::with_capacity(texte.len());
    let mut i = 0;
    while i < c.len() {
        if c[i] == '(' {
            if let Some(n) = c[i + 1..].iter().position(|&x| x == '(' || x == ')') {
                if c[i + 1 + n] == ')' {
                    let dedans: String = c[i + 1..i + 1 + n].iter().collect();
                    if est_plateforme(dedans.trim()) {
                        out.push(' ');
                        i += n + 2;
                        continue;
                    }
                }
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out
}

/// Découpe sur « : » et sur un tiret (-, –, —) entouré de blancs.
fn segments(texte: &str) -> Vec<String> {
    let c: Vec<char> = texte.chars().collect();
    let mut parts = Vec::new();
    let mut courant = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == ':' {
            parts.push(std::mem::take(&mut courant));
            i += 1;
        } else if i + 2 < c.len() && c[i].is_whitespace() && matches!(c[i + 1], '-' | '–' | '—') && c[i + 2].is_whitespace() {
            parts.push(std::mem::take(&mut courant));
            i += 3;
        } else {
            courant.push(c[i]);
            i += 1;
        }
    }
    parts.push(courant);
    parts
}

const EDITION_AVANT: [&str; 10] =
    ["standard", "deluxe", "gold", "ultimate", "complete", "definitive", "anniversary", "premium", "special", "goty"];
const EDITION_APRES: [&str; 7] = ["standard", "deluxe", "gold", "anniversaire", "ultime", "complete", "definitive"];

fn sans_fin(mut m: Vec<String>) -> Vec<String> {
    loop {
        let n = m.len();
        let finit = |suite: &[&str]| n > suite.len() && m[n - suite.len()..].iter().zip(suite).all(|(a, b)| a == b);
        let retire = if finit(&["for", "windows", "launcher"]) || finit(&["for", "windows", "10"]) {
            3
        } else if finit(&["for", "windows"]) {
            2
        } else if finit(&["game", "of", "the", "year", "edition"]) {
            m.truncate(n - 5);
            return m;
        } else if n > 2
            && ((m[n - 1] == "edition" && EDITION_AVANT.contains(&m[n - 2].as_str()))
                || (m[n - 2] == "edition" && EDITION_APRES.contains(&m[n - 1].as_str())))
        {
            m.truncate(n - 2);
            return m;
        } else {
            return m;
        };
        m.truncate(n - retire);
    }
}

// --- Correspondance -------------------------------------------------------------------

/// Un produit du Microsoft Store.
#[derive(Clone, Debug, PartialEq)]
struct Produit {
    id: String,
    titre: String,
}

type Listes = HashMap<String, HashSet<String>>;

/// Ce que le Game Pass a de ce jeu : les formules qui le comprennent, et le produit que le PC
/// Game Pass donne, dont la page de l'appli Xbox permet l'installation.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JeuGamePass {
    pub formules: Vec<String>,
    pub produit_pc: Option<String>,
}

/// Les formules qui comprennent ce jeu, d'après les produits trouvés au Microsoft Store :
/// seuls comptent ceux qui portent le même titre et figurent dans une liste. Vide si aucun.
fn formules_de(titre: &str, produits: &[Produit], listes: &Listes) -> JeuGamePass {
    let voulu = titre_normalise(titre);
    if voulu.is_empty() {
        return JeuGamePass::default();
    }
    let ids: Vec<&str> = produits.iter().filter(|p| titre_normalise(&p.titre) == voulu).map(|p| p.id.as_str()).collect();
    let formules = LISTES
        .iter()
        .filter(|(formule, _)| listes.get(*formule).is_some_and(|l| ids.iter().any(|id| l.contains(*id))))
        .map(|(formule, _)| formule.to_string())
        .collect();
    let produit_pc = listes.get("pc").and_then(|l| ids.iter().find(|id| l.contains(**id))).map(|id| id.to_string());
    JeuGamePass { formules, produit_pc }
}

/// Lit une liste : `[{ siglId, title… }, { id }, { id }…]`.
pub(super) fn lire_liste(r: &Value) -> Vec<String> {
    r.as_array().map(|l| l.iter().filter_map(|e| e["id"].as_str().map(String::from)).collect()).unwrap_or_default()
}

/// Lit la recherche du Store : `{ Results: [{ Products: [{ ProductId, Title }] }] }`.
fn lire_recherche(r: &Value) -> Vec<Produit> {
    r["Results"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|f| f["Products"].as_array().into_iter().flatten())
        .filter_map(|p| Some(Produit { id: p["ProductId"].as_str()?.to_string(), titre: p["Title"].as_str()?.to_string() }))
        .collect()
}

// --- Réseau et cache ------------------------------------------------------------------

pub(super) fn get(url: &str) -> Option<Value> {
    ureq::get(url).timeout(Duration::from_secs(15)).call().ok()?.into_json().ok()
}

#[derive(Serialize, Deserialize, Default)]
struct Cache {
    /// Date de lecture des listes, et les listes elles-mêmes (formule → ids de produits).
    listes_at: u64,
    listes: HashMap<String, Vec<String>>,
    /// Titre réduit → (date, ce que le Game Pass en a).
    titres: HashMap<String, (u64, JeuGamePass)>,
    /// Produit absent de la liste PC → (date, débloqué quand même par le PC Game Pass).
    licences: HashMap<String, (u64, bool)>,
}

impl Cache {
    fn listes_fraiches(&self, t: u64) -> bool {
        t.saturating_sub(self.listes_at) < DUREE_SECS && self.listes.len() == LISTES.len()
    }
}

static VERROU: Mutex<()> = Mutex::new(());

/// ⚠️ « cache » dans le nom : « Vider le cache » (Paramètres) supprime les `*cache*.json`.
/// Un fichier par région : les listes ne sont pas les mêmes partout. Changer la forme de
/// [`Cache`] demande un nouveau numéro de version.
fn fichier(dir: &Path, region: &str) -> PathBuf {
    dir.join(format!("gamepass_cache_v2_{}.json", region.to_lowercase()))
}

fn lire(dir: &Path, region: &str) -> Cache {
    std::fs::read_to_string(fichier(dir, region)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn ecrire(dir: &Path, region: &str, cache: &Cache) {
    if std::fs::create_dir_all(dir).is_ok() {
        if let Ok(json) = serde_json::to_string(cache) {
            let _ = std::fs::write(fichier(dir, region), json);
        }
    }
}

pub(super) fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn telecharger_listes(region: &str) -> Option<HashMap<String, Vec<String>>> {
    let mut lues = HashMap::new();
    for (formule, sigl) in LISTES {
        let r = get(&format!("https://catalog.gamepass.com/sigls/v2?id={sigl}&language=en-us&market={region}"))?;
        lues.insert(formule.to_string(), lire_liste(&r));
    }
    Some(lues)
}

/// Le PC Game Pass débloque-t-il ce produit ? Lu dans ses licences : chaque offre du Store cite
/// les produits qui donnent droit au jeu, abonnements compris. Une offre pas encore ouverte ou
/// déjà close ne compte pas.
fn debloque_par_abonnement(produit: &Value, maintenant: u64) -> bool {
    let en_cours = |offre: &Value| {
        let date = |champ: &str| offre["Conditions"][champ].as_str().and_then(crate::accounts::xbox::date_unix);
        let t = maintenant as i64;
        date("StartDate").is_none_or(|d| d <= t) && date("EndDate").is_none_or(|d| t < d)
    };
    let liste = |v: &Value| v.as_array().cloned().unwrap_or_default();
    liste(&produit["DisplaySkuAvailabilities"])
        .iter()
        .flat_map(|sku| liste(&sku["Availabilities"]))
        .filter(en_cours)
        .flat_map(|offre| liste(&offre["LicensingData"]["SatisfyingEntitlementKeys"]))
        .flat_map(|droit| liste(&droit["EntitlementKeys"]))
        .any(|cle| cle.as_str().is_some_and(|c| c.starts_with(ABONNEMENT_PC)))
}

/// Parmi ces produits du Store, ceux que le PC Game Pass comprend aujourd'hui. `None` si
/// Microsoft n'a pas répondu.
///
/// 🔑 La liste du catalogue ne suffit pas : elle cite parfois un lot (« Avowed Standard
/// Edition ») ou une réédition à la place du produit que le joueur a lancé. Pour un jeu qui n'y
/// est pas, c'est sa licence qui tranche.
pub fn inclus_pc(produits: &[String], dir: &Path) -> Option<HashSet<String>> {
    let catalogue = catalogue_pc(dir)?;
    let (mut inclus, reste): (HashSet<String>, HashSet<String>) =
        produits.iter().filter(|p| !p.is_empty()).cloned().partition(|p| catalogue.contains(p));
    if reste.is_empty() {
        return Some(inclus);
    }

    let region = crate::locale::region();
    let t = maintenant();
    let connues = {
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        lire(dir, &region).licences
    };
    let fraiche = |p: &String| connues.get(p).is_some_and(|(at, _)| t.saturating_sub(*at) < DUREE_SECS);
    let a_lire: Vec<&str> = reste.iter().filter(|p| !fraiche(p)).map(String::as_str).collect();

    let mut lues: HashMap<String, (u64, bool)> = HashMap::new();
    for lot in a_lire.chunks(LOT_PRODUITS) {
        let url = format!(
            "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={}&market={region}&languages=en-us&fieldsTemplate=InstallAgent",
            lot.join(",")
        );
        // Un lot sans réponse garde ce qu'on savait de ses jeux, et sera redemandé.
        let Some(r) = get(&url) else { continue };
        let Some(trouves) = r["Products"].as_array() else { continue };
        // Un produit que le Store ne rend pas n'existe plus : il n'est pas dans l'abonnement.
        lues.extend(lot.iter().map(|p| (p.to_string(), (t, false))));
        for p in trouves.iter().filter(|p| debloque_par_abonnement(p, t)) {
            if let Some(id) = p["ProductId"].as_str() {
                lues.insert(id.to_string(), (t, true));
            }
        }
    }

    let licences = if lues.is_empty() {
        connues
    } else {
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        let mut cache = lire(dir, &region);
        cache.licences.extend(lues);
        cache.licences.retain(|p, _| reste.contains(p));
        ecrire(dir, &region, &cache);
        cache.licences
    };
    inclus.extend(reste.into_iter().filter(|p| licences.get(p).is_some_and(|(_, oui)| *oui)));
    Some(inclus)
}

/// Les identifiants de produit du catalogue PC. `None` si Microsoft n'a pas répondu (ou rend une
/// liste vide, ce qui n'est jamais vrai).
pub(super) fn catalogue_pc(dir: &Path) -> Option<HashSet<String>> {
    let region = crate::locale::region();
    let t = maintenant();
    let cache = {
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        lire(dir, &region)
    };
    let listes = if cache.listes_fraiches(t) {
        cache.listes
    } else {
        let lues = telecharger_listes(&region)?;
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        let mut cache = lire(dir, &region);
        cache.listes_at = t;
        cache.listes = lues.clone();
        ecrire(dir, &region, &cache);
        lues
    };
    listes.get("pc").filter(|l| !l.is_empty()).map(|l| l.iter().cloned().collect())
}

/// Ce que le Game Pass a de ce jeu (formules, produit PC) ; vide si Microsoft ne le trouve pas,
/// `None` s'il n'a pas répondu (la fiche garde alors « Inclus dans le Game Pass »).
pub fn formules(titre: &str, dir: &Path) -> Option<JeuGamePass> {
    let titre: String = titre.trim().chars().take(MAX_TITRE).collect();
    let cle = titre_normalise(&titre);
    if cle.is_empty() {
        return Some(JeuGamePass::default());
    }
    let region = crate::locale::region();
    let t = maintenant();

    let cache = {
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        lire(dir, &region)
    };
    if let Some((at, f)) = cache.titres.get(&cle) {
        if t.saturating_sub(*at) < DUREE_SECS {
            return Some(f.clone());
        }
    }

    let listes_fraiches = cache.listes_fraiches(t);
    let listes_lues = if listes_fraiches { cache.listes.clone() } else { telecharger_listes(&region)? };

    let url = format!(
        "https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market={region}&languages=en-us&productFamilyNames=Games&query={}",
        super::store::urlencode(&titre)
    );
    let produits = lire_recherche(&get(&url)?);
    let listes: Listes = listes_lues.iter().map(|(f, ids)| (f.clone(), ids.iter().cloned().collect())).collect();
    let trouvees = formules_de(&titre, &produits, &listes);

    let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = lire(dir, &region);
    if !listes_fraiches {
        cache.listes_at = t;
        cache.listes = listes_lues;
    }
    cache.titres.retain(|_, (at, _)| t.saturating_sub(*at) < DUREE_SECS);
    cache.titres.insert(cle, (t, trouvees.clone()));
    ecrire(dir, &region, &cache);
    Some(trouvees)
}

/// Pose un catalogue PC en cache, pour les tests qui s'en servent sans réseau.
#[cfg(test)]
pub(super) fn poser_catalogue(dir: &Path, ids: &[&str]) {
    let ids: Vec<String> = ids.iter().map(|s| s.to_string()).collect();
    let listes = LISTES.iter().map(|(f, _)| (f.to_string(), ids.clone())).collect();
    ecrire(dir, &crate::locale::region(), &Cache { listes_at: maintenant(), listes, ..Default::default() });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // ⚠️ Les mêmes cas que `store/test/gamepass.test.js` : les deux doivent s'accorder.
    #[test]
    fn titres_normalises() {
        let cas = [
            ("Hades", "hades"),
            ("Hades II", "hades ii"),
            ("Hollow Knight: Voidheart Edition", "hollow knight"),
            ("Hollow Knight: Edition Coeur-du-Vide", "hollow knight"),
            ("Hollow Knight: Silksong", "hollow knight silksong"),
            ("Forza Horizon 5 Édition standard", "forza horizon 5"),
            ("Forza Horizon 5 Standard Edition", "forza horizon 5"),
            ("Assassin’s Creed IV Black Flag - Édition Gold", "assassin s creed iv black flag"),
            ("Assassin's Creed® IV Black Flag", "assassin s creed iv black flag"),
            ("Minecraft Dungeons for Windows + Launcher", "minecraft dungeons"),
            ("Arkheron (Game Preview)", "arkheron"),
            ("Batman™: Arkham Knight", "batman arkham knight"),
            ("Spider-Man: Miles Morales", "spider man miles morales"),
            ("Warhammer 40,000: Darktide", "warhammer 40 000 darktide"),
            ("The Elder Scrolls V: Skyrim Special Edition", "the elder scrolls v skyrim"),
            ("Fallout: New Vegas Ultimate Edition", "fallout new vegas"),
            ("Mass Effect: Andromeda Deluxe Edition", "mass effect andromeda"),
            ("Diablo III: Reaper of Souls – Ultimate Evil Edition", "diablo iii reaper of souls"),
            ("Drop Duchy - Complete Edition", "drop duchy"),
            ("", ""),
        ];
        for (titre, attendu) in cas {
            assert_eq!(titre_normalise(titre), attendu, "{titre}");
        }
    }

    fn listes() -> Listes {
        let l = |ids: &[&str]| ids.iter().map(|s| s.to_string()).collect::<HashSet<_>>();
        HashMap::from([
            ("essential".into(), l(&["HADES"])),
            ("premium".into(), l(&["HADES", "HADES2", "AWO-PC-NON"])),
            ("ultimate".into(), l(&["HADES", "HADES2", "AWO-CONSOLE", "AWO-PC"])),
            ("pc".into(), l(&["HADES", "HADES2", "AWO-PC"])),
        ])
    }

    fn produit(id: &str, titre: &str) -> Produit {
        Produit { id: id.into(), titre: titre.into() }
    }

    #[test]
    fn formules_des_produits_du_meme_titre() {
        let produits = [produit("HADES2", "Hades II"), produit("HADES", "Hades")];
        assert_eq!(formules_de("Hades", &produits, &listes()).formules, ["essential", "premium", "ultimate", "pc"]);
        assert_eq!(formules_de("Hades II", &produits, &listes()).formules, ["premium", "ultimate", "pc"]);
        let awo = [produit("AWO-CONSOLE", "A Way Out"), produit("AWO-PC", "A Way Out")];
        let trouve = formules_de("A Way Out", &awo, &listes());
        assert_eq!(trouve.formules, ["ultimate", "pc"]);
        // La page à ouvrir est celle de la version PC, même si celle des consoles vient en premier.
        assert_eq!(trouve.produit_pc.as_deref(), Some("AWO-PC"));
        // Au Game Pass des consoles seulement : rien à installer sur ce PC.
        assert_eq!(formules_de("A Way Out", &awo[..1], &listes()).produit_pc, None);
    }

    #[test]
    fn un_autre_titre_ne_prete_pas_ses_formules() {
        assert_eq!(formules_de("Hollow Knight", &[produit("HADES", "Hades")], &listes()), JeuGamePass::default());
        assert_eq!(formules_de("", &[produit("HADES", "")], &listes()), JeuGamePass::default());
    }

    #[test]
    fn lit_les_reponses_de_microsoft() {
        let liste = json!([{ "siglId": "x", "title": "Tous les jeux" }, { "id": "A" }, { "id": "B" }]);
        assert_eq!(lire_liste(&liste), ["A", "B"]);
        let recherche = json!({ "Results": [
            { "Products": [{ "ProductId": "HADES", "Title": "Hades" }] },
            { "Products": [{ "ProductId": "HADES2", "Title": "Hades II" }, { "Title": "sans id" }] }
        ] });
        assert_eq!(lire_recherche(&recherche), [produit("HADES", "Hades"), produit("HADES2", "Hades II")]);
        assert!(lire_recherche(&json!({ "erreur": 1 })).is_empty());
    }

    fn fiche(debut: &str, fin: &str, cles: &[&str]) -> Value {
        json!({ "ProductId": "AVOWED", "DisplaySkuAvailabilities": [{ "Availabilities": [
            { "Actions": ["Details"] },
            { "Conditions": { "StartDate": debut, "EndDate": fin },
              "LicensingData": { "SatisfyingEntitlementKeys": [{ "EntitlementKeys": ["big:AVOWED:0010"] }, { "EntitlementKeys": cles }] } }
        ] }] })
    }

    #[test]
    fn la_licence_dit_si_le_pc_game_pass_debloque_le_jeu() {
        const T: u64 = 1_797_120_000; // 13/12/2026
        let (avant, apres) = ("2024-11-14T18:00:00.0000000Z", "9998-12-30T00:00:00.0000000Z");
        let pc = ["big:CFQ7TTC0KGQ8:0001"];
        assert!(debloque_par_abonnement(&fiche(avant, apres, &pc), T));
        // Le Game Pass des consoles seul, une offre close ou pas encore ouverte : non.
        assert!(!debloque_par_abonnement(&fiche(avant, apres, &["big:CFQ7TTC0K6L8:0004"]), T));
        assert!(!debloque_par_abonnement(&fiche(avant, "2026-01-01T00:00:00.0000000Z", &pc), T));
        assert!(!debloque_par_abonnement(&fiche("2027-01-01T00:00:00.0000000Z", apres, &pc), T));
        assert!(!debloque_par_abonnement(&json!({ "ProductId": "AVOWED" }), T));
    }

    #[test]
    fn inclus_par_la_liste_ou_par_la_licence() {
        let dir = std::env::temp_dir().join(format!("torii-gamepass-pc-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let t = maintenant();
        let mut cache = Cache { listes_at: t, ..Default::default() };
        cache.listes = LISTES.iter().map(|(f, _)| (f.to_string(), vec!["HADES".to_string()])).collect();
        cache.licences = HashMap::from([("AVOWED".into(), (t, true)), ("FORZA4".into(), (t, false))]);
        ecrire(&dir, &crate::locale::region(), &cache);
        let demandes = ["HADES", "AVOWED", "FORZA4", ""].map(String::from);
        assert_eq!(inclus_pc(&demandes, &dir), Some(HashSet::from(["HADES".to_string(), "AVOWED".to_string()])));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn le_cache_sert_sans_appel() {
        let dir = std::env::temp_dir().join(format!("torii-gamepass-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let region = crate::locale::region();
        let mut cache = Cache::default();
        let hades = JeuGamePass { formules: vec!["premium".into()], produit_pc: None };
        cache.titres.insert("hades".into(), (maintenant(), hades.clone()));
        ecrire(&dir, &region, &cache);
        assert_eq!(formules("Hades™", &dir), Some(hades));
        assert_eq!(formules("  ", &dir), Some(JeuGamePass::default()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
