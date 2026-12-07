//! Les abonnements où se trouve un jeu (Game Pass, EA Play, Ubisoft+…), selon le comparateur
//! (ITAD `games/subs/v1`) : le bandeau « Game Pass » des cartes de la Boutique et l'encart de
//! la fiche.
//!
//! 🔑 LA CLÉ ITAD EST PARTAGÉE PAR TOUS LES JOUEURS. Les cartes ne demandent jamais jeu par
//! jeu : l'interface regroupe ce qu'elle affiche, et chaque lot part en UN appel (200 jeux au
//! plus, la limite d'ITAD). Un abonnement bouge à l'échelle de la semaine : la réponse est
//! gardée 12 h sur disque, et le proxy la mutualise 6 h entre joueurs.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// Un abonnement, tel que le rend ITAD.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Abonnement {
    pub id: u32,
    /// Nom affiché par ITAD (« Game Pass », « EA Play »…).
    pub name: String,
    /// Date (ISO 8601) à laquelle le jeu quitte l'abonnement, si elle est annoncée.
    pub leaving: Option<String>,
}

/// Jeux par appel : la limite de `games/subs/v1`.
const TRANCHE: usize = 200;
/// Durée de vie d'une réponse sur disque.
const DUREE_SECS: u64 = 12 * 3600;

#[derive(Serialize, Deserialize, Clone)]
struct Entree {
    at: u64,
    subs: Vec<Abonnement>,
}

type Cache = HashMap<String, Entree>;

/// Plusieurs lots peuvent revenir en même temps : sans verrou, le second effacerait le premier.
static VERROU: Mutex<()> = Mutex::new(());

/// ⚠️ « cache » dans le nom : « Vider le cache » (Paramètres) supprime les `*cache*.json`.
/// Un fichier par région : un jeu peut être dans le Game Pass d'un pays et pas d'un autre.
fn fichier(dir: &Path) -> PathBuf {
    dir.join(format!("itad_subs_cache_v1_{}.json", crate::locale::region().to_lowercase()))
}

fn lire(dir: &Path) -> Cache {
    std::fs::read_to_string(fichier(dir))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn ecrire(dir: &Path, cache: &Cache) {
    if std::fs::create_dir_all(dir).is_ok() {
        if let Ok(json) = serde_json::to_string(cache) {
            let _ = std::fs::write(fichier(dir), json);
        }
    }
}

fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Lit une réponse `games/subs/v1` : `[{ id, subs: [{ id, name, leaving }] }]`.
fn lire_reponse(reponse: &Value) -> HashMap<String, Vec<Abonnement>> {
    reponse
        .as_array()
        .map(|jeux| {
            jeux.iter()
                .filter_map(|jeu| {
                    let id = jeu["id"].as_str()?.to_lowercase();
                    let subs = jeu["subs"]
                        .as_array()
                        .map(|subs| {
                            subs.iter()
                                .filter_map(|s| {
                                    Some(Abonnement {
                                        id: u32::try_from(s["id"].as_u64()?).ok()?,
                                        name: s["name"].as_str()?.to_string(),
                                        leaving: s["leaving"].as_str().map(String::from),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    Some((id, subs))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Les abonnements de ces jeux (ids ITAD). Un jeu sans abonnement a une liste vide ; un jeu
/// dont le comparateur n'a rien dit (panne, pause après un 429) est absent, et sera redemandé.
pub fn abonnements(ids: &[String], dir: &Path) -> HashMap<String, Vec<Abonnement>> {
    let mut voulus: Vec<String> = ids.iter().map(|i| i.trim().to_lowercase()).filter(|i| !i.is_empty()).collect();
    voulus.sort_unstable();
    voulus.dedup();

    let t = maintenant();
    let mut resultat = HashMap::new();
    let mut manquants = Vec::new();
    {
        let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        let cache = lire(dir);
        for id in &voulus {
            match cache.get(id) {
                Some(e) if t.saturating_sub(e.at) < DUREE_SECS => {
                    resultat.insert(id.clone(), e.subs.clone());
                }
                _ => manquants.push(id.clone()),
            }
        }
    }
    if manquants.is_empty() {
        return resultat;
    }

    let chemin = format!("games/subs/v1?country={}", crate::locale::region());
    let mut nouveaux: HashMap<String, Vec<Abonnement>> = HashMap::new();
    for tranche in manquants.chunks(TRANCHE) {
        let Some(reponse) = super::store::post_json(&chemin, &Value::from(tranche.to_vec())) else {
            break; // pause ou panne : les lots suivants échoueraient pareil
        };
        let lus = lire_reponse(&reponse);
        // Un jeu demandé que la réponse ne cite pas n'a, pour ITAD, aucun abonnement.
        for id in tranche {
            nouveaux.insert(id.clone(), lus.get(id).cloned().unwrap_or_default());
        }
    }
    if nouveaux.is_empty() {
        return resultat;
    }

    let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = lire(dir);
    cache.retain(|_, e| t.saturating_sub(e.at) < DUREE_SECS);
    for (id, subs) in &nouveaux {
        cache.insert(id.clone(), Entree { at: t, subs: subs.clone() });
    }
    ecrire(dir, &cache);
    resultat.extend(nouveaux);
    resultat
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lit_la_reponse_d_itad() {
        // Exemple de la documentation d'ITAD (`resp.games.subs.v1.success`).
        let r = json!([
            { "id": "018d937f-24b7-731c-a789-8307ae059efa", "subs": [{ "id": 1, "name": "Prime Gaming", "leaving": "2025-02-26T18:00:00+00:00" }] },
            { "id": "018D937F-700E-7161-9C8D-5423AF1B7C99", "subs": [{ "id": 6, "name": "Game Pass", "leaving": null }] },
            { "id": "sans-abonnement", "subs": [] }
        ]);
        let lus = lire_reponse(&r);
        assert_eq!(lus.len(), 3);
        assert_eq!(
            lus["018d937f-700e-7161-9c8d-5423af1b7c99"],
            vec![Abonnement { id: 6, name: "Game Pass".into(), leaving: None }]
        );
        assert_eq!(lus["018d937f-24b7-731c-a789-8307ae059efa"][0].leaving.as_deref(), Some("2025-02-26T18:00:00+00:00"));
        assert!(lus["sans-abonnement"].is_empty());
    }

    #[test]
    fn une_reponse_illisible_ne_donne_rien() {
        assert!(lire_reponse(&json!({ "error": "x" })).is_empty());
        assert!(lire_reponse(&json!([{ "subs": [] }])).is_empty());
    }

    #[test]
    fn le_cache_sert_sans_appel() {
        let dir = std::env::temp_dir().join(format!("torii-abonnements-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut cache = Cache::new();
        cache.insert(
            "aaaa".into(),
            Entree { at: maintenant(), subs: vec![Abonnement { id: 6, name: "Game Pass".into(), leaving: None }] },
        );
        cache.insert("bbbb".into(), Entree { at: maintenant(), subs: vec![] });
        ecrire(&dir, &cache);
        let r = abonnements(&["AAAA".into(), "bbbb".into(), "bbbb".into()], &dir);
        assert_eq!(r.len(), 2);
        assert_eq!(r["aaaa"][0].name, "Game Pass");
        assert!(r["bbbb"].is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
