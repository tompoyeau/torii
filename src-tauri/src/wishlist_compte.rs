//! La wishlist suit le compte Torii : le même cœur sur le PC et sur la version web.
//!
//! Le fichier local (`platforms::wishlist`, `wishlist_torii.json`) reste ce que lit l'interface ;
//! ce module le tient aligné sur le compte (`server/src/wishlist.js`), dans les deux sens.
//!
//! 🔑 FUSION À TROIS. On retient la liste sur laquelle le PC et le compte étaient d'accord à la
//! dernière synchronisation (`wishlist_compte.json`, la « base »). Comparé à elle, un jeu qui
//! manque d'un côté a été retiré de ce côté-là, et un jeu en plus y a été ajouté : un retrait fait
//! sur le web et un ajout fait sur le PC en même temps survivent tous les deux. Sans base (premier
//! passage de ce PC sur ce compte), les deux listes s'additionnent.
//!
//! 🔑 LE PC SUIT. Un jeu ajouté ou retiré ailleurs passe ici par le même chemin qu'un clic sur le
//! cœur du PC : il est aussi ajouté à la vraie wishlist Steam, ou retiré, quand le jeu y existe.
//!
//! Le PC dépose aussi une copie de sa wishlist **Steam** sur le compte, à chaque lecture
//! (`deposer_steam`) : le web ne peut pas la lire lui-même, la session Steam ne quittant jamais
//! ce PC.
//!
//! Sans session Torii, rien de tout cela ne se fait : la wishlist reste sur l'appareil.

use crate::metadata::store::WishlistItem;
use crate::platforms::wishlist::{self, WishEntry};
use crate::{accounts, metadata, social};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// Un jeu de la wishlist du compte, tel que le rend `GET /v1/me/wishlist`.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct JeuCompte {
    game_id: String,
    #[serde(default)]
    steam_appid: Option<u64>,
    title: String,
    #[serde(default)]
    cover_url: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct WishlistCompte {
    account_id: String,
    items: Vec<JeuCompte>,
}

/// La liste sur laquelle ce PC et ce compte étaient d'accord la dernière fois.
#[derive(Serialize, Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
struct Base {
    account_id: String,
    ids: Vec<String>,
}

fn fichier_base(dir: &Path) -> PathBuf {
    dir.join("wishlist_compte.json")
}

fn lire_base(dir: &Path) -> Option<Base> {
    serde_json::from_str(&std::fs::read_to_string(fichier_base(dir)).ok()?).ok()
}

fn ecrire_base(dir: &Path, base: &Base) {
    if let Ok(texte) = serde_json::to_string(base) {
        let _ = std::fs::write(fichier_base(dir), texte);
    }
}

/// Ce qu'une synchronisation doit faire, d'après les trois listes.
#[derive(Debug, Default, PartialEq)]
struct Plan {
    /// Ajoutés ailleurs : à ajouter ici (et à Steam).
    ajouter_ici: Vec<String>,
    /// Retirés ailleurs : à retirer ici (et de Steam).
    retirer_ici: Vec<String>,
    /// Ajoutés ici : à envoyer au compte.
    envoyer: Vec<String>,
    /// Retirés ici : à retirer du compte.
    supprimer: Vec<String>,
}

/// La fusion à trois, sans effet de bord. `base` absente = premier passage : on additionne.
fn fusion(local: &[String], compte: &[String], base: Option<&[String]>) -> Plan {
    let ici: HashSet<&String> = local.iter().collect();
    let la_bas: HashSet<&String> = compte.iter().collect();
    let avant: HashSet<&String> = base.unwrap_or_default().iter().collect();
    Plan {
        ajouter_ici: compte.iter().filter(|id| !ici.contains(id) && !avant.contains(id)).cloned().collect(),
        retirer_ici: local.iter().filter(|id| !la_bas.contains(id) && avant.contains(id)).cloned().collect(),
        envoyer: local.iter().filter(|id| !la_bas.contains(id) && !avant.contains(id)).cloned().collect(),
        supprimer: compte.iter().filter(|id| !ici.contains(id) && avant.contains(id)).cloned().collect(),
    }
}

/// `true` si une session Torii existe sur ce PC (sans appel réseau).
fn connecte(dir: &Path) -> bool {
    social::token(dir).is_ok()
}

fn chemin_jeu(id: &str) -> String {
    format!("/v1/me/wishlist/{id}")
}

fn put(dir: &Path, e: &WishEntry) -> Result<(), String> {
    let corps = serde_json::json!({ "title": e.title, "coverUrl": e.cover_url, "steamAppid": e.steam_appid });
    social::call::<serde_json::Value>(dir, "PUT", &chemin_jeu(&e.id), Some(corps)).map(|_| ())
}

fn delete(dir: &Path, id: &str) -> Result<(), String> {
    social::call::<serde_json::Value>(dir, "DELETE", &chemin_jeu(id), None).map(|_| ())
}

/// Ajoute un jeu à la wishlist de ce PC, et à Steam s'il y existe. Le chemin d'un clic sur le
/// cœur, et de tout ajout venu d'ailleurs. Renvoie l'entrée enregistrée et si Steam a suivi.
pub fn ajouter_ici(dir: &Path, id: String, title: String, cover_url: Option<String>, appid: Option<u64>) -> (WishEntry, bool) {
    let steam_appid = appid.or_else(|| metadata::store::steam_appid_for(&id));
    let entree = WishEntry { id, steam_appid, title, cover_url };
    let _ = wishlist::add(dir, entree.clone());
    let sur_steam = steam_appid.is_some_and(|a| accounts::steam_set_wishlist(dir, a, true));
    (entree, sur_steam)
}

/// Retire un jeu de la wishlist de ce PC, et de Steam s'il y était.
pub fn retirer_ici(dir: &Path, id: &str) {
    let appid = wishlist::load(dir).into_iter().find(|e| e.id == id).and_then(|e| e.steam_appid);
    let _ = wishlist::remove(dir, id);
    if let Some(a) = appid {
        accounts::steam_set_wishlist(dir, a, false);
    }
}

/// Après un clic sur le cœur du PC : le compte suit, s'il y en a un. Sans réseau, rien n'est
/// perdu : la base ne bouge pas, et la prochaine synchronisation renverra le changement.
pub fn envoyer_ajout(dir: &Path, entree: &WishEntry) {
    if connecte(dir) && put(dir, entree).is_ok() {
        noter(dir, &entree.id, true);
    }
}

/// Après un retrait sur le PC : même principe.
pub fn envoyer_retrait(dir: &Path, id: &str) {
    if connecte(dir) && delete(dir, id).is_ok() {
        noter(dir, id, false);
    }
}

/// Le compte a pris ce changement : la base aussi. Sans base, la prochaine synchronisation
/// fera la première fusion, et trouvera le jeu des deux côtés.
fn noter(dir: &Path, id: &str, present: bool) {
    let Some(mut base) = lire_base(dir) else { return };
    base.ids.retain(|i| i != id);
    if present {
        base.ids.push(id.to_string());
    }
    ecrire_base(dir, &base);
}

/// Aligne la wishlist de ce PC et celle du compte. Renvoie `true` si celle du PC a changé :
/// l'interface doit alors la relire.
pub fn synchroniser(dir: &Path) -> Result<bool, String> {
    if !connecte(dir) {
        return Ok(false);
    }
    let compte: WishlistCompte = social::call(dir, "GET", "/v1/me/wishlist", None)?;
    let locale = wishlist::load(dir);
    let ids_locaux: Vec<String> = locale.iter().map(|e| e.id.clone()).collect();
    let ids_compte: Vec<String> = compte.items.iter().map(|j| j.game_id.clone()).collect();
    let base = lire_base(dir).filter(|b| b.account_id == compte.account_id).map(|b| b.ids);
    let plan = fusion(&ids_locaux, &ids_compte, base.as_deref());

    // Ce que le compte contient, mis à jour au fil des envois réussis : ce sera la base.
    let mut accord: HashSet<String> = ids_compte.into_iter().collect();
    let mut change = false;

    for id in &plan.ajouter_ici {
        let Some(jeu) = compte.items.iter().find(|j| &j.game_id == id) else { continue };
        let (entree, _) = ajouter_ici(dir, jeu.game_id.clone(), jeu.title.clone(), jeu.cover_url.clone(), jeu.steam_appid);
        change = true;
        if !wishlist::load(dir).iter().any(|e| &e.id == id) {
            // Pas écrit ici : hors de la base, pour que la prochaine fois le retente au lieu
            // de le prendre pour un retrait fait sur ce PC.
            accord.remove(id);
            continue;
        }
        // Le web ajoute souvent sans appid Steam : celui que ce PC a trouvé sert à tous.
        if jeu.steam_appid.is_none() && entree.steam_appid.is_some() {
            let _ = put(dir, &entree);
        }
    }
    for id in &plan.retirer_ici {
        retirer_ici(dir, id);
        change = true;
        if wishlist::load(dir).iter().any(|e| &e.id == id) {
            // Pas retiré ici : dans la base, pour que la prochaine fois le retente au lieu de
            // le prendre pour un ajout fait sur ce PC (qui le renverrait au compte).
            accord.insert(id.clone());
        }
    }
    for id in &plan.envoyer {
        if let Some(e) = locale.iter().find(|e| &e.id == id) {
            if put(dir, e).is_ok() {
                accord.insert(id.clone());
            }
        }
    }
    for id in &plan.supprimer {
        if delete(dir, id).is_ok() {
            accord.remove(id);
        }
    }

    let mut ids: Vec<String> = accord.into_iter().collect();
    ids.sort();
    ecrire_base(dir, &Base { account_id: compte.account_id, ids });
    Ok(change)
}

/// Dépose sur le compte la copie de la wishlist Steam, telle que ce PC vient de la lire.
/// Sans session Torii, ou si le serveur ne répond pas, tant pis : la prochaine lecture refera.
pub fn deposer_steam(dir: &Path, jeux: &[WishlistItem]) {
    if !connecte(dir) {
        return;
    }
    let items: Vec<serde_json::Value> = jeux
        .iter()
        .map(|j| {
            serde_json::json!({
                "appId": j.app_id,
                "gameId": j.game_id,
                "title": j.title,
                "coverFallbackUrl": j.cover_fallback_url,
            })
        })
        .collect();
    let _ = social::call::<serde_json::Value>(dir, "PUT", "/v1/me/wishlist/steam", Some(serde_json::json!({ "items": items })));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn premier_passage_additionne() {
        let plan = fusion(&v(&["a", "b"]), &v(&["b", "c"]), None);
        assert_eq!(plan, Plan { ajouter_ici: v(&["c"]), envoyer: v(&["a"]), ..Default::default() });
    }

    #[test]
    fn un_retrait_fait_ailleurs_se_fait_ici() {
        // b était des deux côtés ; le web l'a retiré.
        let plan = fusion(&v(&["a", "b"]), &v(&["a"]), Some(&v(&["a", "b"])));
        assert_eq!(plan, Plan { retirer_ici: v(&["b"]), ..Default::default() });
    }

    #[test]
    fn un_retrait_fait_ici_part_au_compte() {
        let plan = fusion(&v(&["a"]), &v(&["a", "b"]), Some(&v(&["a", "b"])));
        assert_eq!(plan, Plan { supprimer: v(&["b"]), ..Default::default() });
    }

    #[test]
    fn ajout_et_retrait_simultanes_survivent_tous_les_deux() {
        // Le PC a ajouté c pendant que le web retirait b, et ajoutait d.
        let plan = fusion(&v(&["a", "b", "c"]), &v(&["a", "d"]), Some(&v(&["a", "b"])));
        assert_eq!(
            plan,
            Plan { ajouter_ici: v(&["d"]), retirer_ici: v(&["b"]), envoyer: v(&["c"]), supprimer: vec![] }
        );
    }

    #[test]
    fn deja_d_accord_rien_a_faire() {
        assert_eq!(fusion(&v(&["a", "b"]), &v(&["b", "a"]), Some(&v(&["a", "b"]))), Plan::default());
        assert_eq!(fusion(&[], &[], None), Plan::default());
    }
}
