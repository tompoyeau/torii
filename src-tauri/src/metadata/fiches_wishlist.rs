//! Le titre et la jaquette des jeux de la wishlist Steam, demandés à **Steam**.
//!
//! 🔑 **ILS VENAIENT DU COMPARATEUR, UN APPEL PAR JEU** (`games/lookup/v1`) : 80 requêtes pour
//! une wishlist de 70 jeux, à chaque chargement, sur une clé partagée par tous les utilisateurs.
//! Deux minutes plus tard, le comparateur refusait tout le monde. Steam donne la même chose en un
//! appel pour cent jeux, sans clé, et la réponse se garde une semaine.

use super::vitrine::{self, GET_ITEMS};
use super::{steam_art, store};
use crate::locale;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Steam refuse une adresse trop longue (414 à 300 jeux), et la question passe dedans.
const TRANCHE: usize = 100;
/// Le visuel d'un jeu à venir change souvent avant sa sortie.
const DUREE: u64 = 7 * 86_400;
/// Jeux que Steam ne nomme pas (retirés de la vente) : demandés au comparateur, quelques-uns
/// à la fois, pour ne jamais refaire une salve.
const MAX_REPLIS: usize = 5;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub(super) struct Fiche {
    /// Vide si personne ne connaît ce jeu : l'interface écrit « Jeu Steam ».
    pub titre: String,
    pub jaquette: Option<String>,
    at: u64,
}

/// ⚠️ « cache » dans le nom : « Vider le cache » (Paramètres) supprime les `*cache*.json`.
fn fichier(dir: &Path) -> PathBuf {
    dir.join("wishlist_fiches_cache_v1.json")
}

fn maintenant() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Les fiches de ces jeux. Si Steam ne répond pas, les anciennes servent encore.
pub(super) fn fiches(appids: &[u64], dir: &Path) -> HashMap<u64, Fiche> {
    let mut cache: HashMap<u64, Fiche> = std::fs::read_to_string(fichier(dir))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    let t = maintenant();
    let a_demander: Vec<u64> = appids
        .iter()
        .copied()
        .filter(|a| cache.get(a).map_or(true, |f| t.saturating_sub(f.at) >= DUREE))
        .collect();
    if a_demander.is_empty() {
        return cache;
    }

    let mut sans_nom = Vec::new();
    for tranche in a_demander.chunks(TRANCHE) {
        let Some(items) = demander(tranche) else { continue };
        let trouvees: HashMap<u64, Fiche> = items.iter().filter_map(|i| lire(i, t)).collect();
        sans_nom.extend(tranche.iter().copied().filter(|a| !trouvees.contains_key(a)));
        cache.extend(trouvees);
    }
    for appid in sans_nom.into_iter().take(MAX_REPLIS) {
        // Pas de réponse (refus, panne) : on ne retient rien, le jeu sera redemandé.
        let Some(r) = store::get_json(&format!("games/lookup/v1?appid={appid}")) else { break };
        let titre = r["game"]["title"].as_str().unwrap_or_default().to_string();
        cache.insert(appid, Fiche { titre, jaquette: None, at: t });
    }

    if std::fs::create_dir_all(dir).is_ok() {
        if let Ok(json) = serde_json::to_string(&cache) {
            let _ = std::fs::write(fichier(dir), json);
        }
    }
    cache
}

/// ⚠️ En anglais quelle que soit la langue de l'interface : ces titres s'affichent à côté de
/// ceux du comparateur, qui n'en a pas d'autres, et partent avec la copie du compte.
fn demander(appids: &[u64]) -> Option<Vec<Value>> {
    let ids: Vec<Value> = appids.iter().map(|a| json!({ "appid": a })).collect();
    vitrine::steam(
        GET_ITEMS,
        &json!({
            "ids": ids,
            "context": { "language": "english", "country_code": locale::region() },
            "data_request": { "include_assets": true },
        }),
    )
}

fn lire(item: &Value, t: u64) -> Option<(u64, Fiche)> {
    let appid = item["appid"].as_u64().or_else(|| item["id"].as_u64())?;
    let titre = item["name"].as_str().map(str::trim).filter(|n| !n.is_empty())?.to_string();
    let jaquette = steam_art::adresse_asset(&item["assets"], &["library_capsule_2x", "library_capsule"]);
    Some((appid, Fiche { titre, jaquette, at: t }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Réponse réelle de `GetItems` (19/12/2026, raccourcie) : un jeu à venir, et un appid inconnu.
    #[test]
    fn lit_le_titre_et_la_jaquette() {
        let jeu = json!({
            "id": 2075800, "success": 1, "visible": true, "name": "STAR WARS Zero Company™", "appid": 2075800,
            "assets": {
                "asset_url_format": "steam/apps/2075800/${FILENAME}?t=1790340688",
                "library_capsule": "b31b/library_capsule.jpg",
                "library_capsule_2x": "b31b/library_capsule_2x.jpg"
            }
        });
        let (appid, f) = lire(&jeu, 1).unwrap();
        assert_eq!((appid, f.titre.as_str()), (2075800, "STAR WARS Zero Company™"));
        assert!(f.jaquette.unwrap().ends_with("/b31b/library_capsule_2x.jpg?t=1790340688"));
        assert_eq!(lire(&json!({ "id": 99999999, "success": 15, "visible": false }), 1), None);
    }

    #[test]
    fn une_fiche_gardee_ne_redemande_rien() {
        let dir = std::env::temp_dir().join(format!("torii-fiches-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let connue = Fiche { titre: "Hades".into(), jaquette: None, at: maintenant() };
        let cache = HashMap::from([(1145360u64, connue.clone())]);
        std::fs::write(fichier(&dir), serde_json::to_string(&cache).unwrap()).unwrap();
        assert_eq!(fiches(&[1145360], &dir).get(&1145360), Some(&connue));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
