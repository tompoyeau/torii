//! Les dernières réponses du comparateur de prix, gardées sur ce PC.
//!
//! 🔑 **LA CLÉ ITAD EST UNE POUR TOUS LES UTILISATEURS DE TORII**, et elle sature. Pendant
//! ces quelques minutes, la Boutique et la wishlist se vidaient de leurs prix. Ce module
//! garde ce que le comparateur a répondu en dernier, et le ressort :
//! - **tout de suite**, sans appel, pour un prix relevé il y a moins de cinq minutes (ouvrir
//!   la fiche d'un jeu qu'on vient de voir dans un rayon ne redemande rien) ;
//! - **faute de mieux**, quelques heures, quand le comparateur refuse ou ne répond pas.
//!
//! ⚠️ Un prix de secours n'est jamais présenté comme un prix du moment : il porte l'heure de
//! son relevé (`_releve`), que l'interface affiche. Une offre terminée depuis est retirée.
//!
//! Le proxy fait la même chose à son échelle (`proxy/src/secours.js`) : ce qu'un autre joueur a
//! demandé sert à celui-ci. Sa réponse arrive datée de la même façon, et passe par ici aussi.
//!
//! Le texte des recherches n'est jamais gardé : il n'a rien à faire dans un fichier.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

/// Champ ajouté aux entrées qui ne sont pas du moment : l'heure du relevé (Unix, secondes).
const RELEVE: &str = "_releve";

/// En deçà, un prix déjà relevé ressert sans appel.
const PRIX_FRAIS: u64 = 5 * 60;
/// ⚠️ IsThereAnyDeal accepte qu'on garde ses prix SIX HEURES au plus. Un peu moins ici : la réponse
/// a pu attendre jusqu'à vingt minutes dans la mémoire du proxy sans le dire.
const SECOURS_PRIX: u64 = 5 * 3600;
/// La description d'un jeu (titre, studio, notes) vieillit bien mieux que son prix.
const SECOURS_INFOS: u64 = 7 * 86_400;

/// Une entrée de prix pèse ~5 Ko : le fichier reste sous 3 Mo.
const MAX_PRIX: usize = 500;
const MAX_REPONSES: usize = 60;

/// Un accueil complet fait une demi-douzaine de réponses d'affilée : une seule écriture.
const DELAI_ECRITURE: Duration = Duration::from_secs(5);

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Garde {
    at: u64,
    v: Value,
}

#[derive(Serialize, Deserialize, Default, Debug)]
struct Memoire {
    /// Les offres d'un jeu, par `chemin|id` : le chemin porte le pays.
    prix: HashMap<String, Garde>,
    /// Les réponses entières (vitrine, infos d'un jeu), par chemin.
    reponses: HashMap<String, Garde>,
}

fn cle_prix(chemin: &str, id: &str) -> String {
    format!("{chemin}|{id}")
}

/// Combien de temps la réponse à ce chemin peut servir de secours. `None` : on ne la garde pas.
fn duree_reponse(chemin: &str) -> Option<u64> {
    match chemin.split('?').next()? {
        "deals/v2" => Some(SECOURS_PRIX),
        "games/info/v2" => Some(SECOURS_INFOS),
        _ => None,
    }
}

impl Memoire {
    fn noter_prix(&mut self, chemin: &str, entrees: &[Value], t: u64) {
        for e in entrees {
            let Some(id) = e["id"].as_str() else { continue };
            poser(&mut self.prix, cle_prix(chemin, id), alleger(e), releve(e).unwrap_or(t));
        }
        borner(&mut self.prix, MAX_PRIX);
    }

    /// Les prix encore frais, et les jeux qu'il faut demander.
    fn prix_frais(&self, chemin: &str, ids: &[String], t: u64) -> (Vec<Value>, Vec<String>) {
        let mut frais = Vec::new();
        let mut reste = Vec::new();
        for id in ids {
            match self.prix.get(&cle_prix(chemin, id)) {
                Some(g) if t.saturating_sub(g.at) < PRIX_FRAIS => frais.push(g.v.clone()),
                _ => reste.push(id.clone()),
            }
        }
        (frais, reste)
    }

    fn derniers_prix(&self, chemin: &str, ids: &[String], t: u64) -> Vec<Value> {
        ids.iter()
            .filter_map(|id| self.prix.get(&cle_prix(chemin, id)))
            .filter(|g| t.saturating_sub(g.at) < SECOURS_PRIX)
            .map(|g| {
                let mut v = g.v.clone();
                if let Some(offres) = v["deals"].as_array_mut() {
                    offres.retain(|o| !finie(o, t));
                }
                v[RELEVE] = json!(g.at);
                v
            })
            .collect()
    }

    fn noter_reponse(&mut self, chemin: &str, v: &Value, t: u64) {
        if duree_reponse(chemin).is_none() {
            return;
        }
        // Une vitrine de secours envoyée par le proxy : chaque carte porte la même heure.
        let at = v["list"].as_array().and_then(|l| l.first()).and_then(releve).unwrap_or(t);
        poser(&mut self.reponses, chemin.to_string(), v.clone(), at);
        borner(&mut self.reponses, MAX_REPONSES);
    }

    fn derniere_reponse(&self, chemin: &str, t: u64) -> Option<Value> {
        let duree = duree_reponse(chemin)?;
        let g = self.reponses.get(chemin).filter(|g| t.saturating_sub(g.at) < duree)?;
        let mut v = g.v.clone();
        if let Some(liste) = v.get_mut("list").and_then(Value::as_array_mut) {
            liste.retain(|it| !finie(&it["deal"], t));
        }
        marquer(&mut v, g.at);
        Some(v)
    }
}

/// Garde la réponse la plus récente : un secours du proxy peut être plus vieux que le nôtre.
fn poser(ou: &mut HashMap<String, Garde>, cle: String, v: Value, at: u64) {
    if ou.get(&cle).is_some_and(|g| g.at > at) {
        return;
    }
    ou.insert(cle, Garde { at, v });
}

/// Au-delà de `max`, les plus anciennes partent.
fn borner(ou: &mut HashMap<String, Garde>, max: usize) {
    if ou.len() <= max {
        return;
    }
    let mut ages: Vec<(u64, String)> = ou.iter().map(|(c, g)| (g.at, c.clone())).collect();
    ages.sort_unstable();
    for (_, cle) in ages.into_iter().take(ou.len() - max) {
        ou.remove(&cle);
    }
}

/// Une entrée de prix réduite à ce que Torii lit : ITAD en donne le double.
fn alleger(e: &Value) -> Value {
    let offres: Vec<Value> = e["deals"]
        .as_array()
        .map(|l| {
            l.iter()
                .map(|d| {
                    json!({
                        "shop": { "name": d["shop"]["name"] },
                        "price": d["price"], "regular": d["regular"], "cut": d["cut"],
                        "voucher": d["voucher"], "flag": d["flag"], "drm": d["drm"],
                        "expiry": d["expiry"], "url": d["url"],
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    json!({ "id": e["id"], "historyLow": e["historyLow"], "deals": offres })
}

/// L'heure du relevé d'une entrée de secours ; `None` pour une entrée du moment.
pub(super) fn releve(entree: &Value) -> Option<u64> {
    entree[RELEVE].as_u64()
}

/// Date les jeux d'une réponse : le tableau des prix, ou la `list` de la vitrine.
pub(super) fn marquer(v: &mut Value, at: u64) {
    let liste = match v {
        Value::Array(l) => Some(l),
        Value::Object(o) => o.get_mut("list").and_then(Value::as_array_mut),
        _ => None,
    };
    for it in liste.into_iter().flatten().filter(|it| it.is_object()) {
        it[RELEVE] = json!(at);
    }
}

/// L'offre est-elle terminée ?
fn finie(offre: &Value, t: u64) -> bool {
    offre["expiry"].as_str().and_then(instant).is_some_and(|fin| fin <= t as i64)
}

/// « 2026-10-29T16:00:00+01:00 » → Unix, décalage compris.
fn instant(s: &str) -> Option<i64> {
    let base = crate::accounts::gog::parse_iso_to_unix(s)?;
    let fuseau = s.get(19..)?.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let signe = match fuseau.chars().next() {
        Some('+') => 1,
        Some('-') => -1,
        _ => return Some(base), // « Z », ou rien
    };
    let chiffres: String = fuseau.chars().filter(char::is_ascii_digit).collect();
    let (h, m) = (chiffres.get(0..2)?.parse::<i64>().ok()?, chiffres.get(2..4)?.parse::<i64>().ok()?);
    Some(base - signe * (h * 3600 + m * 60))
}

// --- La mémoire de l'application ---------------------------------------------------

static DOSSIER: OnceLock<PathBuf> = OnceLock::new();
static MEMOIRE: Mutex<Option<Memoire>> = Mutex::new(None);
static ECRITURE_PREVUE: AtomicBool = AtomicBool::new(false);

/// ⚠️ Le mot `cache` dans le nom n'est pas décoratif : « Vider le cache » (Paramètres)
/// supprime les `*cache*.json` du dossier de config.
const FICHIER: &str = "itad_secours_cache_v1.json";

/// Retient le dossier de config, au démarrage. Sans lui (tests), rien ne s'écrit.
pub fn init(config_dir: PathBuf) {
    let _ = DOSSIER.set(config_dir);
}

/// « Vider le cache » : la mémoire aussi, sinon elle réécrirait le fichier juste après.
pub fn oublier() {
    *MEMOIRE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Memoire::default());
}

fn avec<T>(f: impl FnOnce(&mut Memoire) -> T) -> T {
    let mut garde = MEMOIRE.lock().unwrap_or_else(|e| e.into_inner());
    let memoire = garde.get_or_insert_with(|| {
        DOSSIER
            .get()
            .and_then(|d| std::fs::read_to_string(d.join(FICHIER)).ok())
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    });
    f(memoire)
}

fn maintenant() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Écrit la mémoire dans quelques secondes, une fois pour toutes les réponses d'ici là.
fn prevoir_ecriture() {
    let Some(dir) = DOSSIER.get() else { return };
    if ECRITURE_PREVUE.swap(true, Ordering::AcqRel) {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(DELAI_ECRITURE);
        ECRITURE_PREVUE.store(false, Ordering::Release);
        let Some(texte) = avec(|m| serde_json::to_string(m).ok()) else { return };
        // Par un fichier voisin : une coupure en pleine écriture laisserait un JSON tronqué.
        let voisin = dir.join(format!("{FICHIER}.tmp"));
        if std::fs::write(&voisin, texte).is_ok() {
            let _ = std::fs::rename(&voisin, dir.join(FICHIER));
        }
    });
}

pub(super) fn noter_prix(chemin: &str, entrees: &[Value]) {
    avec(|m| m.noter_prix(chemin, entrees, maintenant()));
    prevoir_ecriture();
}

pub(super) fn prix_frais(chemin: &str, ids: &[String]) -> (Vec<Value>, Vec<String>) {
    avec(|m| m.prix_frais(chemin, ids, maintenant()))
}

pub(super) fn derniers_prix(chemin: &str, ids: &[String]) -> Vec<Value> {
    avec(|m| m.derniers_prix(chemin, ids, maintenant()))
}

pub(super) fn noter_reponse(chemin: &str, v: &Value) {
    if duree_reponse(chemin).is_some() {
        avec(|m| m.noter_reponse(chemin, v, maintenant()));
        prevoir_ecriture();
    }
}

pub(super) fn derniere_reponse(chemin: &str) -> Option<Value> {
    avec(|m| m.derniere_reponse(chemin, maintenant()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FR: &str = "games/prices/v3?country=FR";
    const T: u64 = 1_797_000_000;

    fn ids(l: &[&str]) -> Vec<String> {
        l.iter().map(|s| s.to_string()).collect()
    }

    fn entree(id: &str, montant: f64) -> Value {
        json!({
            "id": id, "historyLow": { "all": { "amount": 5 } },
            "deals": [{ "shop": { "id": 61, "name": "Steam" }, "price": { "amount": montant }, "url": "https://s", "timestamp": "x" }]
        })
    }

    #[test]
    fn un_prix_recent_ressert_sans_appel() {
        let mut m = Memoire::default();
        m.noter_prix(FR, &[entree("a", 10.0)], T);
        let (frais, reste) = m.prix_frais(FR, &ids(&["a", "b"]), T + 60);
        assert_eq!(frais.len(), 1);
        assert_eq!(releve(&frais[0]), None, "un prix du moment ne porte pas d'heure");
        assert_eq!(reste, ids(&["b"]));
        // Passé cinq minutes, il se redemande. Un autre pays, toujours.
        assert_eq!(m.prix_frais(FR, &ids(&["a"]), T + PRIX_FRAIS).1, ids(&["a"]));
        assert_eq!(m.prix_frais("games/prices/v3?country=US", &ids(&["a"]), T).1, ids(&["a"]));
    }

    #[test]
    fn un_prix_de_secours_porte_son_heure_et_finit_par_perimer() {
        let mut m = Memoire::default();
        m.noter_prix(FR, &[entree("a", 10.0)], T);
        let secours = m.derniers_prix(FR, &ids(&["a", "inconnu"]), T + 3600);
        assert_eq!(secours.len(), 1);
        assert_eq!(releve(&secours[0]), Some(T));
        assert_eq!(secours[0]["deals"][0]["price"]["amount"], json!(10.0));
        assert_eq!(secours[0]["deals"][0]["shop"]["name"], json!("Steam"));
        assert!(m.derniers_prix(FR, &ids(&["a"]), T + SECOURS_PRIX).is_empty());
    }

    /// Le secours du proxy arrive daté : il ne doit ni passer pour frais, ni remplacer plus récent.
    #[test]
    fn un_secours_du_proxy_garde_son_age() {
        let mut m = Memoire::default();
        let mut vieux = json!([entree("a", 10.0)]);
        marquer(&mut vieux, T - 3600);
        m.noter_prix(FR, vieux.as_array().unwrap(), T);
        assert!(m.prix_frais(FR, &ids(&["a"]), T).0.is_empty());
        assert_eq!(releve(&m.derniers_prix(FR, &ids(&["a"]), T)[0]), Some(T - 3600));

        m.noter_prix(FR, &[entree("a", 8.0)], T);
        m.noter_prix(FR, vieux.as_array().unwrap(), T + 1);
        assert_eq!(m.prix_frais(FR, &ids(&["a"]), T + 1).0[0]["deals"][0]["price"]["amount"], json!(8.0));
    }

    #[test]
    fn une_offre_terminee_ne_ressort_pas() {
        let fin = instant("2026-12-19T12:00:00+01:00").unwrap();
        assert_eq!(fin, instant("2026-12-19T11:00:00Z").unwrap());
        assert_eq!(fin, instant("2026-12-19T06:00:00.000-05:00").unwrap());
        let mut e = entree("a", 10.0);
        e["deals"][0]["expiry"] = json!("2026-12-19T12:00:00+01:00");
        let mut m = Memoire::default();
        m.noter_prix(FR, &[e], fin as u64 - 600);
        assert_eq!(m.derniers_prix(FR, &ids(&["a"]), fin as u64 - 1)[0]["deals"].as_array().unwrap().len(), 1);
        assert!(m.derniers_prix(FR, &ids(&["a"]), fin as u64)[0]["deals"].as_array().unwrap().is_empty());
    }

    #[test]
    fn la_vitrine_ressort_datee_et_les_recherches_ne_sont_pas_gardees() {
        let mut m = Memoire::default();
        m.noter_reponse("deals/v2?country=FR", &json!({ "list": [{ "id": "a", "deal": {} }] }), T);
        let v = m.derniere_reponse("deals/v2?country=FR", T + 60).unwrap();
        assert_eq!(releve(&v["list"][0]), Some(T));
        assert!(m.derniere_reponse("deals/v2?country=US", T).is_none());

        m.noter_reponse("games/search/v1?title=secret", &json!({ "results": [] }), T);
        assert!(!serde_json::to_string(&m).unwrap().contains("secret"));
    }

    /// Les infos d'un jeu ne sont pas une liste : elles ressortent telles quelles.
    #[test]
    fn les_infos_d_un_jeu_ressortent_telles_quelles() {
        let mut m = Memoire::default();
        let infos = json!({ "id": "a", "title": "Hades", "appid": 1145360 });
        m.noter_reponse("games/info/v2?id=a", &infos, T);
        assert_eq!(m.derniere_reponse("games/info/v2?id=a", T + 2 * 86_400), Some(infos));
    }

    #[test]
    fn les_plus_anciens_partent_en_premier() {
        let mut m = Memoire::default();
        for i in 0..(MAX_PRIX as u64 + 10) {
            m.noter_prix(FR, &[entree(&i.to_string(), 1.0)], T + i);
        }
        assert_eq!(m.prix.len(), MAX_PRIX);
        assert!(!m.prix.contains_key(&cle_prix(FR, "9")));
        assert!(m.prix.contains_key(&cle_prix(FR, "10")));
    }
}
