//! Le catalogue entier du PC Game Pass, pour la page « Game Pass » de la Boutique : tous les
//! jeux, et trois sélections de Microsoft (ajouts récents, départs, plus populaires).
//!
//! Les listes ne donnent que des identifiants de produit ; titres et jaquettes viennent de la
//! fiche de chaque jeu au Microsoft Store. 🔑 Plus de 600 jeux, soit 2 Mo : la page les demande
//! par paquets ([`fiches`]) et montre ce qui arrive, puis tout sort du cache. Ensuite, seuls les
//! jeux nouvellement ajoutés sont demandés.
//!
//! ⚠️ Mêmes adresses non documentées que [`super::gamepass`].

use super::gamepass::{catalogue_pc, get, lire_liste, maintenant, titre_normalise};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const AJOUTS: &str = "163cdff5-442e-4957-97f5-1050a3546511";
const DEPARTS: &str = "cc7fc951-d00f-410e-9e02-5e4628e04163";
const POPULAIRES: &str = "a884932a-f02b-40c8-a903-a008c23b1df1";

const UN_JOUR: u64 = 24 * 3600;
/// Un titre ou une jaquette ne change presque jamais.
const DUREE_FICHE: u64 = 30 * UN_JOUR;
/// Produits demandés par appel au Store, et par appel de la page.
const LOT_PRODUITS: usize = 20;
const MAX_DEMANDE: usize = 60;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JeuCatalogue {
    /// Identifiant de produit : sa page de l'appli Xbox permet de l'installer.
    pub id: String,
    pub titre: String,
    /// Titre réduit ([`titre_normalise`]) : reconnaît le jeu dans la bibliothèque et au comparateur.
    pub titre_court: String,
    pub studio: Option<String>,
    pub jaquette: Option<String>,
    /// Nom de famille du paquet, en minuscules : l'identifiant du jeu dans la bibliothèque
    /// (`xbox:<paquet>`). Absent quand le produit est un lot.
    pub paquet: Option<String>,
}

/// Des identifiants de produit, dans l'ordre de Microsoft.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Selections {
    ajouts: Vec<String>,
    departs: Vec<String>,
    populaires: Vec<String>,
}

#[derive(Serialize)]
pub struct Catalogue {
    tous: Vec<String>,
    #[serde(flatten)]
    selections: Selections,
    /// Les fiches déjà connues ; les autres se demandent avec [`fiches`].
    jeux: Vec<JeuCatalogue>,
}

#[derive(Serialize, Deserialize, Default)]
struct Cache {
    selections_at: u64,
    selections: Selections,
    /// Produit → (date, fiche).
    fiches: HashMap<String, (u64, JeuCatalogue)>,
}

static VERROU: Mutex<()> = Mutex::new(());

/// « cache » dans le nom, pour « Vider le cache ». Par langue : les titres sont traduits.
/// Les titres y sont gardés réduits : changer leur réduction demande un nouveau numéro.
fn fichier(dir: &Path) -> PathBuf {
    let langue = if crate::locale::en() { "en" } else { "fr" };
    dir.join(format!("gamepass_catalogue_cache_v1_{}_{langue}.json", crate::locale::region().to_lowercase()))
}

fn lire(dir: &Path) -> Cache {
    std::fs::read_to_string(fichier(dir)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn ecrire(dir: &Path, cache: &Cache) {
    if std::fs::create_dir_all(dir).is_ok() {
        if let Ok(json) = serde_json::to_string(cache) {
            let _ = std::fs::write(fichier(dir), json);
        }
    }
}

/// Le catalogue et les fiches déjà connues. `None` si Microsoft n'a pas donné la liste ; une
/// sélection sans réponse reste celle qu'on avait, ou vide.
pub fn catalogue(dir: &Path) -> Option<Catalogue> {
    let en_cours = catalogue_pc(dir)?;
    let t = maintenant();
    let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = lire(dir);
    if t.saturating_sub(cache.selections_at) >= UN_JOUR {
        let region = crate::locale::region();
        let mut toutes = true;
        let mut relire = |sigl: &str, liste: &mut Vec<String>| {
            match get(&format!("https://catalog.gamepass.com/sigls/v2?id={sigl}&language=en-us&market={region}")) {
                Some(r) => *liste = lire_liste(&r),
                None => toutes = false,
            }
        };
        relire(AJOUTS, &mut cache.selections.ajouts);
        relire(DEPARTS, &mut cache.selections.departs);
        relire(POPULAIRES, &mut cache.selections.populaires);
        if toutes {
            cache.selections_at = t;
        }
        // Un jeu sorti du catalogue n'a plus de fiche à garder.
        cache.fiches.retain(|id, _| en_cours.contains(id));
        ecrire(dir, &cache);
    }

    let garder = |liste: Vec<String>| liste.into_iter().filter(|id| en_cours.contains(id)).collect();
    let selections = Selections {
        ajouts: garder(cache.selections.ajouts),
        departs: garder(cache.selections.departs),
        populaires: garder(cache.selections.populaires),
    };
    let jeux = cache
        .fiches
        .into_values()
        .filter(|(at, jeu)| t.saturating_sub(*at) < DUREE_FICHE && en_cours.contains(&jeu.id))
        .map(|(_, jeu)| jeu)
        .collect();
    let mut tous: Vec<String> = en_cours.into_iter().collect();
    tous.sort();
    Some(Catalogue { tous, selections, jeux })
}

/// Les fiches de ces produits, demandées au Store et gardées. `None` s'il n'a rien répondu.
pub fn fiches(ids: &[String], dir: &Path) -> Option<Vec<JeuCatalogue>> {
    let ids: Vec<&str> = ids.iter().map(String::as_str).filter(|id| est_un_produit(id)).take(MAX_DEMANDE).collect();
    let langue = if crate::locale::en() { "en-us" } else { "fr-fr,en-us" };
    let mut lues = Vec::new();
    let mut repondu = false;
    for lot in ids.chunks(LOT_PRODUITS) {
        let Some(r) = demander(lot, langue) else { continue };
        repondu = true;
        lues.extend(r["Products"].as_array().into_iter().flatten().filter_map(lire_fiche));
    }
    if !repondu && !ids.is_empty() {
        return None;
    }
    let t = maintenant();
    let _verrou = VERROU.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = lire(dir);
    cache.fiches.extend(lues.iter().map(|j| (j.id.clone(), (t, j.clone()))));
    ecrire(dir, &cache);
    Some(lues)
}

/// Les titres sous lesquels chercher le jeu au comparateur de prix, qui ne connaît que les
/// titres anglais : l'entier, puis le réduit (« Avowed Standard Edition », « avowed »).
pub fn titres_anglais(id: &str) -> Option<Vec<String>> {
    if !est_un_produit(id) {
        return None;
    }
    let jeu = lire_fiche(demander(&[id], "en-us")?["Products"].get(0)?)?;
    Some(vec![jeu.titre, jeu.titre_court])
}

/// Un identifiant de produit du Store : il entre tel quel dans une adresse.
fn est_un_produit(id: &str) -> bool {
    (8..=16).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn demander(ids: &[&str], langues: &str) -> Option<Value> {
    get(&format!(
        "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={}&market={}&languages={langues}&fieldsTemplate=StoreSDK",
        ids.join(","),
        crate::locale::region()
    ))
}

fn lire_fiche(produit: &Value) -> Option<JeuCatalogue> {
    let id = produit["ProductId"].as_str()?.to_string();
    let textes = produit["LocalizedProperties"].get(0)?;
    let titre = titre_affiche(textes["ProductTitle"].as_str()?);
    if titre.is_empty() {
        return None;
    }
    let texte = |champ: &str| textes[champ].as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
    let image = |usage: &str| {
        textes["Images"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|i| i["ImagePurpose"] == usage)
            .and_then(|i| i["Uri"].as_str())
            .map(|u| crate::accounts::xbox::adresse_image(u, 400))
    };
    Some(JeuCatalogue {
        id,
        titre_court: titre_normalise(&titre),
        titre,
        studio: texte("DeveloperName").or_else(|| texte("PublisherName")),
        jaquette: image("Poster").or_else(|| image("BoxArt")),
        paquet: produit["Properties"]["PackageFamilyName"].as_str().filter(|s| !s.is_empty()).map(str::to_lowercase),
    })
}

/// Ce que Microsoft ajoute au nom du jeu et qui n'apprend rien ici. Un morceau qui en contient un
/// autre passe avant lui.
const FINS: [&str; 22] = [
    " (Game Preview)", " (Aperçu)", " (Windows 10)", " for Windows + Launcher", " for Windows 10", " for Windows", " for PC",
    " pour Windows 10", " - Windows 10 Edition", " - PC Edition", " Windows Edition", " Windows", " Xbox One",
    " - Pack Cross-Gen", " - Édition Cross-Gen", " - Cross-Gen Edition", " - Cross-Gen Bundle",
    " - Édition Digitale Standard", " - Digital Standard Edition", " Édition Standard", " Standard Edition", " Standard",
];

/// Le titre sans marques, plateforme ni « Édition Standard ». Les autres éditions restent :
/// elles disent ce que l'abonnement donne.
fn titre_affiche(brut: &str) -> String {
    let mut titre = brut.replace(['™', '®', '©'], "").trim().to_string();
    loop {
        let court = match FINS.iter().find_map(|fin| titre.strip_suffix(fin)) {
            Some(reste) => reste.trim_end_matches([' ', ':', '-', '–']).to_string(),
            None => crate::platforms::xbox::titre_propre(&titre),
        };
        if court.is_empty() || court == titre {
            return titre;
        }
        titre = court;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lit_une_fiche() {
        let produit = json!({ "ProductId": "9MSVPJCHHRPR", "Properties": { "PackageFamilyName": "Microsoft.Avowed_8we" }, "LocalizedProperties": [{
            "ProductTitle": "Avowed™ Standard Edition",
            "DeveloperName": "", "PublisherName": "Xbox Game Studios",
            "Images": [
                { "ImagePurpose": "BoxArt", "Uri": "//store-images.s-microsoft.com/image/carre" },
                { "ImagePurpose": "Poster", "Uri": "//store-images.s-microsoft.com/image/affiche" }
            ]
        }] });
        assert_eq!(
            lire_fiche(&produit),
            Some(JeuCatalogue {
                id: "9MSVPJCHHRPR".into(),
                titre: "Avowed".into(),
                titre_court: "avowed".into(),
                studio: Some("Xbox Game Studios".into()),
                jaquette: Some("https://store-images.s-microsoft.com/image/affiche?w=400".into()),
                paquet: Some("microsoft.avowed_8we".into()),
            })
        );
        assert_eq!(lire_fiche(&json!({ "ProductId": "9MSVPJCHHRPR" })), None);
    }

    #[test]
    fn titres_affiches() {
        for (brut, attendu) in [
            ("Call of Duty®: Black Ops 6 - Édition Standard (Windows)", "Call of Duty: Black Ops 6"),
            ("Forza Horizon 6 Standard Edition", "Forza Horizon 6"),
            ("Age of Empires II: Definitive Edition", "Age of Empires II: Definitive Edition"),
            ("Battlefield™ 6 - PC", "Battlefield 6"),
            ("Halo Wars 2: Standard Edition", "Halo Wars 2"),
            ("Schedule I (Aperçu)", "Schedule I"),
            ("Minecraft Legends for Windows + Launcher", "Minecraft Legends"),
            ("Genesis Noir: Windows Edition", "Genesis Noir"),
            ("DOOM Eternal Standard Edition (PC)", "DOOM Eternal"),
            ("Minecraft: Java & Bedrock Edition for PC", "Minecraft: Java & Bedrock Edition"),
            ("Call of Duty®: Modern Warfare® - Digital Standard Edition (Windows)", "Call of Duty: Modern Warfare"),
            ("Hades", "Hades"),
        ] {
            assert_eq!(titre_affiche(brut), attendu, "{brut}");
        }
    }

    #[test]
    fn seuls_des_identifiants_entrent_dans_une_adresse() {
        assert!(est_un_produit("9NHRDQVFPQ34"));
        for id in ["", "9NHR", "9NHRDQVFPQ34&x=1", "../../etc/passwd", "demo"] {
            assert!(!est_un_produit(id), "{id}");
        }
    }

    #[test]
    fn le_cache_rend_les_fiches_des_jeux_encore_au_catalogue() {
        let dir = std::env::temp_dir().join(format!("torii-gp-catalogue-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let t = maintenant();
        super::super::gamepass::poser_catalogue(&dir, &["AAAAAAAAAAAA", "BBBBBBBBBBBB"]);
        let fiche = |id: &str| JeuCatalogue { id: id.into(), titre: id.into(), titre_court: id.into(), studio: None, jaquette: None, paquet: None };
        let mut cache = Cache { selections_at: t, ..Default::default() };
        cache.selections.ajouts = vec!["BBBBBBBBBBBB".into(), "PARTIPARTI12".into()];
        for id in ["AAAAAAAAAAAA", "PARTIPARTI12"] {
            cache.fiches.insert(id.into(), (t, fiche(id)));
        }
        ecrire(&dir, &cache);
        let lu = catalogue(&dir).unwrap();
        assert_eq!(lu.tous, ["AAAAAAAAAAAA", "BBBBBBBBBBBB"]);
        assert_eq!(lu.selections.ajouts, ["BBBBBBBBBBBB"]);
        assert_eq!(lu.jeux, [fiche("AAAAAAAAAAAA")]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
