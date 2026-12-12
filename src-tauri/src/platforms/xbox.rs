//! Jeux du **Microsoft Store et du Game Pass** installés sur ce PC (plateforme `xbox`).
//!
//! # Pourquoi pas un dossier
//!
//! L'appli Xbox installe où l'utilisateur le lui demande : `C:\XboxGames` par défaut, mais
//! aussi `E:\Games`, `D:\Xbox`… (un fichier `.GamingRoot` à la racine de chaque disque
//! retient ce choix). Et la Game Bar ne note pas le chemin de ces jeux. Reconnaître un jeu
//! Game Pass à son dossier, c'est donc rater la moitié des installations.
//!
//! # Ce qui ne dépend d'aucun chemin
//!
//! Chaque jeu du Store est un **paquet** Windows, enregistré pour l'utilisateur, et chaque
//! jeu au format actuel (GDK, tout le Game Pass PC) porte un `MicrosoftGame.config` à la
//! racine de son paquet. C'est le fichier de configuration documenté par Microsoft : il
//! donne le nom du jeu, l'identifiant de son exécutable (pour le lancer comme le menu
//! Démarrer) et son identifiant de produit dans le Store.
//!
//! La racine annoncée (`C:\Program Files\WindowsApps\<paquet>`) n'est qu'une suite de
//! liens vers le vrai dossier : on la résout pour retrouver celui que l'utilisateur voit
//! (`E:\Games\<jeu>`), qui sert à mesurer la taille et à reconnaître les process.
//!
//! # Accès n'est pas possession
//!
//! Rien ne dit si le jeu a été acheté ou s'il vient de l'abonnement : ces jeux sont donc
//! `installed` sans être `owned`. Désinstallés, ils quittent la bibliothèque, sauf si un
//! compte Xbox est connecté (cf. `accounts::xbox`) : ils y restent alors « non installés ».

use crate::models::GameDto;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Préfixe des identifiants de jeu : `xbox:<famille du paquet>`.
const PREFIXE: &str = "xbox:";

/// Identifiant d'un jeu d'après la famille de son paquet. En minuscules : le compte Xbox et
/// Windows ne l'écrivent pas forcément avec la même casse, et c'est cet id qui réunit le jeu
/// du compte et le jeu installé.
pub(crate) fn id(famille: &str) -> String {
    format!("{PREFIXE}{}", famille.to_lowercase())
}

/// Retire ce qui ne fait pas partie du nom : marques, et précisions de plateforme que seul le
/// Store ajoute (« Fallout 4 (PC) ») et qui empêcheraient de reconnaître le jeu ailleurs.
pub(crate) fn titre_propre(brut: &str) -> String {
    let sans_marques: String = brut.chars().filter(|c| !matches!(c, '™' | '®' | '©')).collect();
    let titre = sans_marques.trim();
    for fin in [" (Windows Version)", " (Windows)", " - Windows 11", " - Windows 10", " - Windows", " (PC)", " - PC", " PC"] {
        if let Some(reste) = titre.strip_suffix(fin) {
            return reste.trim_end().to_string();
        }
    }
    titre.to_string()
}

/// Le fichier qui fait d'un paquet du Store un jeu.
const CONFIG: &str = "MicrosoftGame.config";

/// Ce que `MicrosoftGame.config` apprend d'un jeu.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct ConfigJeu {
    /// Nom affiché (`ShellVisuals DefaultDisplayName`), absent s'il renvoie à une ressource
    /// traduite (`ms-resource:…`) qu'on ne sait pas lire.
    pub titre: Option<String>,
    /// Identifiant de l'exécutable à lancer (`Executable Id`), celui du menu Démarrer.
    pub app_id: Option<String>,
    /// Identifiant du produit dans le Store (`StoreId`, ex. `9PJ6FV3130QZ`).
    pub store_id: Option<String>,
}

/// Lit les trois informations utiles d'un `MicrosoftGame.config`.
///
/// Pas de bibliothèque XML pour si peu : le format est fixé par Microsoft, et on ne lit
/// que des attributs de balises connues.
pub(crate) fn lire_config(xml: &str) -> ConfigJeu {
    let titre = balises(xml, "ShellVisuals")
        .first()
        .and_then(|b| attribut(b, "DefaultDisplayName"))
        .filter(|t| lisible(t));
    // Le jeu PC d'abord : un même paquet peut décrire d'autres appareils.
    let executables = balises(xml, "Executable");
    let app_id = executables
        .iter()
        .find(|b| attribut(b, "TargetDeviceFamily").is_some_and(|f| f.eq_ignore_ascii_case("PC")))
        .or_else(|| executables.first())
        .and_then(|b| attribut(b, "Id"))
        .filter(|id| !id.is_empty());
    let store_id = contenu(xml, "StoreId").filter(|s| !s.is_empty());
    ConfigJeu { titre, app_id, store_id }
}

/// Un nom qu'on peut afficher tel quel (pas une référence à une ressource traduite).
fn lisible(nom: &str) -> bool {
    let nom = nom.trim();
    !nom.is_empty() && !nom.starts_with("ms-resource:") && !nom.starts_with("@{")
}

/// Les balises ouvrantes `<nom …>` du document (sans `<nomPlusLong…>`).
fn balises<'a>(xml: &'a str, nom: &str) -> Vec<&'a str> {
    let ouvrante = format!("<{nom}");
    xml.match_indices(ouvrante.as_str())
        .filter_map(|(debut, _)| {
            let reste = &xml[debut + ouvrante.len()..];
            // `<Executable ` oui, `<ExecutableList>` non.
            if !reste.starts_with(|c: char| c.is_whitespace() || c == '/' || c == '>') {
                return None;
            }
            let fin = reste.find('>')?;
            Some(&reste[..fin])
        })
        .collect()
}

/// Valeur d'un attribut `nom="…"` dans le contenu d'une balise.
fn attribut(balise: &str, nom: &str) -> Option<String> {
    let mut depuis = 0;
    while let Some(pos) = balise[depuis..].find(nom) {
        let debut = depuis + pos;
        let avant = balise[..debut].chars().last();
        let apres = &balise[debut + nom.len()..];
        // Le nom doit être entier (`Id`, pas la fin de `TitleId`) et suivi de `=`.
        if avant.is_some_and(char::is_whitespace) {
            let apres = apres.trim_start();
            if let Some(valeur) = apres.strip_prefix('=') {
                let valeur = valeur.trim_start();
                let guillemet = valeur.chars().next().filter(|c| *c == '"' || *c == '\'')?;
                let valeur = &valeur[1..];
                let fin = valeur.find(guillemet)?;
                return Some(entites(&valeur[..fin]));
            }
        }
        depuis = debut + nom.len();
    }
    None
}

/// Texte d'un élément simple `<nom>…</nom>`.
fn contenu(xml: &str, nom: &str) -> Option<String> {
    let debut = xml.find(&format!("<{nom}>"))? + nom.len() + 2;
    let fin = xml[debut..].find(&format!("</{nom}>"))?;
    Some(entites(xml[debut..debut + fin].trim()))
}

/// Entités XML de base (`Tom Clancy&apos;s` → « Tom Clancy's »).
fn entites(s: &str) -> String {
    s.replace("&apos;", "'")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

/// Famille d'un paquet d'après son nom complet : `Nom_Version_Archi_Ressource_Éditeur` →
/// `Nom_Éditeur`. La famille ne change pas d'une version à l'autre : c'est elle qui fait
/// l'identité du jeu.
pub(crate) fn famille(nom_complet: &str) -> Option<String> {
    let morceaux: Vec<&str> = nom_complet.split('_').collect();
    if morceaux.len() < 5 || morceaux[0].is_empty() || morceaux[morceaux.len() - 1].is_empty() {
        return None;
    }
    Some(format!("{}_{}", morceaux[0], morceaux[morceaux.len() - 1]))
}

/// Retire le préfixe `\\?\` que Windows met aux chemins résolus.
fn sans_prefixe(chemin: &Path) -> PathBuf {
    let texte = chemin.to_string_lossy();
    if let Some(reste) = texte.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{reste}"));
    }
    PathBuf::from(texte.strip_prefix(r"\\?\").unwrap_or(&texte).to_string())
}

/// Le dossier du jeu tel que l'utilisateur le voit, à partir de la racine du paquet.
///
/// La racine annoncée est un lien (parfois deux) vers le dossier `Content` du jeu, rangé
/// dans le dossier choisi dans l'appli Xbox. On garde le dossier qui contient `Content` :
/// c'est lui qui porte le nom du jeu, et il contient aussi ses shaders et ses données.
fn dossier_reel(racine: &Path) -> PathBuf {
    let Ok(resolu) = std::fs::canonicalize(racine) else {
        return racine.to_path_buf();
    };
    let resolu = sans_prefixe(&resolu);
    let est_content = resolu
        .file_name()
        .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("Content"));
    match resolu.parent() {
        Some(parent) if est_content && parent.parent().is_some() => parent.to_path_buf(),
        _ => resolu,
    }
}

/// Cet exécutable fait-il partie d'un jeu du Store ? Vrai si l'un de ses dossiers parents
/// contient un `MicrosoftGame.config`, quel que soit le disque ou le nom du dossier.
///
/// Sert à la détection hors launcher : un tel jeu appartient à la plateforme `xbox`, il ne
/// doit jamais devenir un jeu « détecté » en double.
pub(crate) fn dans_un_jeu_du_store(exe: &str) -> bool {
    Path::new(exe)
        .ancestors()
        .skip(1)
        .take(8)
        .any(|dossier| dossier.parent().is_some() && dossier.join(CONFIG).is_file())
}

/// Un paquet qui est un jeu, tel que Windows l'enregistre.
#[derive(Clone)]
struct PaquetDeJeu {
    config: ConfigJeu,
    racine: PathBuf,
    /// Nom affiché par Windows, repli quand le jeu n'en donne pas de lisible.
    nom_affiche: Option<String>,
}

/// Ce qu'on a appris de chaque paquet, par nom complet (`None` : ce n'est pas un jeu).
///
/// Un nom complet contient la version : ce qu'il désigne ne change jamais. On ne lit donc
/// chaque paquet qu'une fois, et un relevé suivant se contente de lister les noms. C'est
/// ce qui compte : la veille de la bibliothèque relit les jeux installés toutes les 10 s,
/// et un PC compte des centaines de paquets.
static CONNUS: Mutex<Option<HashMap<String, Option<PaquetDeJeu>>>> = Mutex::new(None);

/// Lit un paquet : son dossier racine, son nom affiché, et sa configuration de jeu s'il en
/// a une. `Err` quand on ne peut pas encore trancher (dossier absent : installation en
/// cours, disque débranché) : on reposera la question au relevé suivant.
fn lire_paquet(racine: &str, nom_affiche: Option<String>) -> Result<Option<PaquetDeJeu>, ()> {
    if racine.is_empty() {
        return Ok(None);
    }
    let racine = PathBuf::from(racine);
    match std::fs::read(racine.join(CONFIG)) {
        Ok(octets) => Ok(Some(PaquetDeJeu { config: lire_config(&texte(&octets)), racine, nom_affiche })),
        Err(_) if racine.is_dir() => Ok(None),
        Err(_) => Err(()),
    }
}

/// Texte d'un fichier XML, qu'il soit en UTF-8 (avec ou sans BOM) ou en UTF-16.
fn texte(octets: &[u8]) -> String {
    match octets {
        [0xFF, 0xFE, reste @ ..] => utf16(reste, u16::from_le_bytes),
        [0xFE, 0xFF, reste @ ..] => utf16(reste, u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, reste @ ..] => String::from_utf8_lossy(reste).into_owned(),
        _ => String::from_utf8_lossy(octets).into_owned(),
    }
}

fn utf16(octets: &[u8], lire: fn([u8; 2]) -> u16) -> String {
    let mots: Vec<u16> = octets.chunks_exact(2).map(|p| lire([p[0], p[1]])).collect();
    String::from_utf16_lossy(&mots)
}

#[cfg(windows)]
fn depot_de_paquets() -> Option<winreg::RegKey> {
    winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .open_subkey(r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages")
        .ok()
}

/// Marque « installés » les jeux du compte dont le paquet est d'un **ancien format**, sans
/// `MicrosoftGame.config` : rien ne les distingue d'une application ordinaire, mais le compte,
/// lui, sait que ce sont des jeux. Les paquets au format actuel sont laissés à [`scan`].
#[cfg(windows)]
pub(crate) fn completer_anciens_paquets(jeux: &mut [GameDto]) {
    if jeux.is_empty() {
        return;
    }
    let Some(depot) = depot_de_paquets() else { return };
    let par_id: HashMap<String, usize> = jeux.iter().enumerate().map(|(i, j)| (j.id.clone(), i)).collect();
    for nom_complet in depot.enum_keys().flatten() {
        let Some(famille) = famille(&nom_complet) else { continue };
        let Some(&i) = par_id.get(&id(&famille)) else { continue };
        let Ok(cle) = depot.open_subkey(&nom_complet) else { continue };
        let racine = PathBuf::from(cle.get_value::<String, _>("PackageRootFolder").unwrap_or_default());
        if racine.join(CONFIG).is_file() {
            continue;
        }
        // Sans manifeste lisible, rien à lancer : Windows garde parfois la trace d'un paquet parti.
        let Ok(manifeste) = std::fs::read(racine.join("AppxManifest.xml")) else { continue };
        let Some(application) = application_du_manifeste(&texte(&manifeste)) else { continue };
        let dossier = dossier_reel(&racine);
        let jeu = &mut jeux[i];
        jeu.installed = true;
        jeu.size_gb = GameDto::bytes_to_gb(super::taille_dossier(&dossier));
        jeu.install_dir = Some(dossier.to_string_lossy().to_string());
        jeu.launch_target = cible(&famille, Some(&application));
    }
}

#[cfg(not(windows))]
pub(crate) fn completer_anciens_paquets(_jeux: &mut [GameDto]) {}

/// L'identifiant de la première application d'un `AppxManifest.xml`.
fn application_du_manifeste(xml: &str) -> Option<String> {
    balises(xml, "Application").first().and_then(|b| attribut(b, "Id")).filter(|id| !id.is_empty())
}

/// Les paquets de jeu enregistrés pour l'utilisateur courant, par nom complet.
///
/// Lus dans le dépôt de paquets de Windows (`HKCU\…\AppModel\Repository\Packages`) : une
/// sous-clé par paquet, avec son dossier racine et son nom affiché. Aucun droit
/// d'administrateur, aucun appel réseau.
#[cfg(windows)]
fn paquets_de_jeu() -> Vec<(String, PaquetDeJeu)> {
    let Some(depot) = depot_de_paquets() else {
        return Vec::new();
    };
    let Ok(mut connus) = CONNUS.lock() else {
        return Vec::new();
    };
    let connus = connus.get_or_insert_with(HashMap::new);
    let mut jeux = Vec::new();
    for nom_complet in depot.enum_keys().flatten() {
        let paquet = match connus.get(&nom_complet) {
            Some(connu) => connu.clone(),
            None => {
                let Ok(cle) = depot.open_subkey(&nom_complet) else { continue };
                let racine: String = cle.get_value("PackageRootFolder").unwrap_or_default();
                let nom_affiche = cle.get_value::<String, _>("DisplayName").ok().filter(|n| lisible(n));
                let Ok(lu) = lire_paquet(&racine, nom_affiche) else { continue };
                connus.insert(nom_complet.clone(), lu.clone());
                lu
            }
        };
        if let Some(paquet) = paquet {
            jeux.push((nom_complet, paquet));
        }
    }
    jeux
}

#[cfg(not(windows))]
fn paquets_de_jeu() -> Vec<(String, PaquetDeJeu)> {
    Vec::new()
}

/// Un jeu du Store installé, avec ce qu'il faut pour le relancer et le désinstaller.
struct JeuInstalle {
    famille: String,
    config: ConfigJeu,
    nom_affiche: Option<String>,
    racine: PathBuf,
    /// Version, tirée du nom complet : quand deux versions sont enregistrées (mise à jour
    /// en cours), on garde la plus récente.
    version: Vec<u32>,
}

fn jeux_installes() -> Vec<JeuInstalle> {
    let mut par_famille: HashMap<String, JeuInstalle> = HashMap::new();
    for (nom_complet, paquet) in paquets_de_jeu() {
        let Some(famille) = famille(&nom_complet) else { continue };
        let version: Vec<u32> = nom_complet
            .split('_')
            .nth(1)
            .unwrap_or_default()
            .split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect();
        let jeu = JeuInstalle { famille: famille.clone(), config: paquet.config, nom_affiche: paquet.nom_affiche, racine: paquet.racine, version };
        match par_famille.get(&famille) {
            Some(deja) if deja.version >= jeu.version => {}
            _ => {
                par_famille.insert(famille, jeu);
            }
        }
    }
    par_famille.into_values().collect()
}

/// Les jeux installés et leur identifiant de produit : (id du jeu, `StoreId`).
pub(crate) fn produits_installes() -> Vec<(String, String)> {
    jeux_installes().into_iter().filter_map(|j| Some((id(&j.famille), j.config.store_id?))).collect()
}

/// Nom présentable tiré du nom de paquet, en dernier recours (`Publisher.MonJeu` → « MonJeu »).
fn nom_de_paquet(famille: &str) -> String {
    let nom = famille.split('_').next().unwrap_or(famille);
    nom.rsplit('.').next().unwrap_or(nom).to_string()
}

/// Les jeux du Store et du Game Pass installés pour l'utilisateur.
pub fn scan() -> Vec<GameDto> {
    jeux_installes()
        .into_iter()
        .map(|jeu| {
            let dossier = dossier_reel(&jeu.racine);
            let titre = jeu
                .config
                .titre
                .clone()
                .or(jeu.nom_affiche.clone())
                .unwrap_or_else(|| nom_de_paquet(&jeu.famille));
            GameDto {
                id: id(&jeu.famille),
                title: titre_propre(&titre),
                platform: "xbox".into(),
                installed: true,
                size_gb: GameDto::bytes_to_gb(super::taille_dossier(&dossier)),
                install_dir: Some(dossier.to_string_lossy().to_string()),
                launch_target: cible(&jeu.famille, jeu.config.app_id.as_deref()),
                ..Default::default()
            }
        })
        .collect()
}

/// Cible de lancement : `Famille!IdApplication`, l'identifiant que le menu Démarrer ouvre
/// (`shell:AppsFolder\…`). `Game` est l'identifiant par défaut des projets GDK.
fn cible(famille: &str, app_id: Option<&str>) -> String {
    format!("{famille}!{}", app_id.unwrap_or("Game"))
}

/// La famille de paquet d'une cible de lancement (`Famille!Id` → `Famille`).
pub(crate) fn famille_de_cible(cible: &str) -> &str {
    cible.split('!').next().unwrap_or(cible)
}

/// Adresse de la page d'un jeu **non installé**, d'où on l'installe. La cible est son
/// identifiant de produit (page de l'appli Xbox) ou, à défaut, la famille de son paquet
/// (avec un `_`), que seul le Microsoft Store comprend.
pub fn adresse_de_page(cible: &str) -> String {
    if cible.contains('_') {
        format!("ms-windows-store://pdp/?PFN={cible}")
    } else {
        format!("msxbox://game/?productId={cible}")
    }
}

/// Adresse qui lance le jeu comme le menu Démarrer.
pub fn adresse_de_lancement(cible: &str) -> String {
    format!(r"shell:AppsFolder\{cible}")
}

/// Adresse de la page du jeu dans l'appli Xbox (d'où on le gère et le désinstalle), ou
/// à défaut la liste des applications installées de Windows.
pub fn adresse_de_gestion(cible: &str) -> String {
    let famille = famille_de_cible(cible);
    let store_id = jeux_installes()
        .into_iter()
        .find(|j| j.famille.eq_ignore_ascii_case(famille))
        .and_then(|j| j.config.store_id);
    match store_id {
        Some(id) => format!("msxbox://game/?productId={id}"),
        None => "ms-settings:appsfeatures".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Extrait du `MicrosoftGame.config` de Dune: Awakening, un jeu du Game Pass.
    const DUNE: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<Game configVersion="1">
  <Identity Name="FuncomOsloAS.ProjectSeabass" Publisher="CN=8AAB9AD2-6438-4E52-9FCD-E8FF88909907" Version="2.0.25.0" />
  <ShellVisuals DefaultDisplayName="Dune: Awakening" PublisherDisplayName="Funcom Oslo AS" StoreLogo="Resources\StoreLogo.png" Description="ms-resource:AppDescription" />
  <ExecutableList>
    <Executable Name="DuneSandbox/Binaries/WinGDK/DuneSandbox_BE.exe" Id="AppDuneAwakeningShipping" OverrideDisplayName="ms-resource:AppDisplayName" TargetDeviceFamily="PC" />
  </ExecutableList>
  <TitleId>6A24AB5C</TitleId>
  <StoreId>9PJ6FV3130QZ</StoreId>
</Game>"#;

    #[test]
    fn lit_la_config_d_un_jeu() {
        let c = lire_config(DUNE);
        assert_eq!(c.titre.as_deref(), Some("Dune: Awakening"));
        assert_eq!(c.app_id.as_deref(), Some("AppDuneAwakeningShipping"));
        assert_eq!(c.store_id.as_deref(), Some("9PJ6FV3130QZ"));
    }

    #[test]
    fn prend_l_executable_pc_et_ignore_les_ressources() {
        let xml = r#"<Game>
  <ShellVisuals DefaultDisplayName="ms-resource:Titre" />
  <ExecutableList>
    <Executable Name="console.exe" Id="Console" TargetDeviceFamily="Scarlett" />
    <Executable Name="pc.exe" Id='PcGame' TargetDeviceFamily="PC" />
  </ExecutableList>
</Game>"#;
        let c = lire_config(xml);
        assert_eq!(c.titre, None, "une ressource traduite n'est pas un titre");
        assert_eq!(c.app_id.as_deref(), Some("PcGame"));
        assert_eq!(c.store_id, None);
    }

    #[test]
    fn decode_les_entites_et_les_noms_d_attribut_entiers() {
        let xml = r#"<ShellVisuals XDefaultDisplayName="faux" DefaultDisplayName="Tom Clancy&apos;s &amp; co" />"#;
        assert_eq!(lire_config(xml).titre.as_deref(), Some("Tom Clancy's & co"));
        assert_eq!(attribut(r#" TitleId="1" Id="2""#, "Id").as_deref(), Some("2"));
    }

    #[test]
    fn application_du_manifeste_trouve_le_bon_attribut() {
        let xml = r#"<Package><Applications>
            <Application VersionId="faux" Id="Minecraft" Executable="a.exe"><x/></Application>
        </Applications></Package>"#;
        assert_eq!(application_du_manifeste(xml).as_deref(), Some("Minecraft"));
        assert_eq!(application_du_manifeste("<Package><Applications></Applications></Package>"), None);
    }

    #[test]
    fn titres_sans_les_precisions_du_store() {
        assert_eq!(titre_propre("Fallout 4 (PC)"), "Fallout 4");
        assert_eq!(titre_propre("Wolfenstein: Youngblood - PC"), "Wolfenstein: Youngblood");
        assert_eq!(titre_propre("Revenge of the Savage Planet PC"), "Revenge of the Savage Planet");
        assert_eq!(titre_propre("Golf With Your Friends (Windows Version)"), "Golf With Your Friends");
        assert_eq!(titre_propre("A Game About Digging A Hole™"), "A Game About Digging A Hole");
        assert_eq!(titre_propre("Generation Zero®"), "Generation Zero");
        assert_eq!(titre_propre("A Plague Tale: Innocence - Windows 10"), "A Plague Tale: Innocence");
        assert_eq!(titre_propre("SnowRunner - Windows"), "SnowRunner");
        // Un titre qui contient ces lettres ailleurs qu'à la fin ne bouge pas.
        assert_eq!(titre_propre("PC Building Simulator"), "PC Building Simulator");
    }

    /// Le compte et Windows doivent tomber sur le même id, sinon le jeu apparaît deux fois.
    #[test]
    fn meme_id_quelle_que_soit_la_casse() {
        assert_eq!(id("Editeur.Jeu_abc"), id("editeur.JEU_abc"));
    }

    #[test]
    fn page_d_un_jeu_pas_installe() {
        assert_eq!(adresse_de_page("9PJ6FV3130QZ"), "msxbox://game/?productId=9PJ6FV3130QZ");
        assert_eq!(adresse_de_page("Editeur.Jeu_abc"), "ms-windows-store://pdp/?PFN=Editeur.Jeu_abc");
    }

    #[test]
    fn lit_l_utf16() {
        let mut octets = vec![0xFF, 0xFE];
        for u in "<StoreId>9ABC</StoreId>".encode_utf16() {
            octets.extend(u.to_le_bytes());
        }
        assert_eq!(lire_config(&texte(&octets)).store_id.as_deref(), Some("9ABC"));
    }

    #[test]
    fn famille_et_cible() {
        assert_eq!(
            famille("FuncomOsloAS.ProjectSeabass_2.0.25.0_x64__pkaskhy6cdq4g").as_deref(),
            Some("FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g")
        );
        assert_eq!(famille("pas-un-paquet"), None);
        let c = cible("FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g", Some("AppDuneAwakeningShipping"));
        assert_eq!(c, "FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g!AppDuneAwakeningShipping");
        assert_eq!(famille_de_cible(&c), "FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g");
        assert_eq!(
            adresse_de_lancement(&c),
            r"shell:AppsFolder\FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g!AppDuneAwakeningShipping"
        );
        assert_eq!(nom_de_paquet("FuncomOsloAS.ProjectSeabass_pkaskhy6cdq4g"), "ProjectSeabass");
    }

    #[test]
    fn retire_le_prefixe_des_chemins_resolus() {
        assert_eq!(sans_prefixe(Path::new(r"\\?\E:\Games\Un Jeu\Content")), PathBuf::from(r"E:\Games\Un Jeu\Content"));
        assert_eq!(sans_prefixe(Path::new(r"\\?\UNC\nas\jeux")), PathBuf::from(r"\\nas\jeux"));
        assert_eq!(sans_prefixe(Path::new(r"E:\Games")), PathBuf::from(r"E:\Games"));
    }

    /// Un exécutable rangé sous le dossier d'un jeu du Store est reconnu, où qu'il soit.
    #[test]
    fn reconnait_un_executable_du_store_par_son_dossier() {
        let base = std::env::temp_dir().join(format!("torii-xbox-{}", std::process::id()));
        let content = base.join("Un Jeu").join("Content");
        let bin = content.join("Jeu").join("Binaries").join("WinGDK");
        std::fs::create_dir_all(&bin).unwrap();
        let exe = bin.join("Jeu-WinGDK-Shipping.exe");
        assert!(!dans_un_jeu_du_store(&exe.to_string_lossy()));
        std::fs::write(content.join(CONFIG), DUNE).unwrap();
        assert!(dans_un_jeu_du_store(&exe.to_string_lossy()));
        // Le dossier réel d'un jeu est celui qui contient `Content`.
        assert_eq!(normalise(&dossier_reel(&content)), normalise(&base.join("Un Jeu")));
        let _ = std::fs::remove_dir_all(&base);
    }

    fn normalise(p: &Path) -> String {
        crate::platforms::normalize(&sans_prefixe(&std::fs::canonicalize(p).unwrap()).to_string_lossy())
    }
}
