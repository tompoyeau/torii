//! Jeux **détectés hors launcher** — Genshin Impact, Dofus, un jeu Game Pass, un
//! exécutable posé sur le disque…
//!
//! Le surveillant de process ([`crate::procwatch`]) ne reconnaissait que les jeux issus
//! d'un scan de bibliothèque : tout ce qui vit hors Steam/Epic/GOG/Riot/Ubisoft était
//! invisible, donc jamais daté dans « Récemment joué » ni diffusé aux amis. C'est ici
//! qu'on comble le trou.
//!
//! # Comment sait-on qu'un `.exe` est un jeu ?
//!
//! On ne le devine pas : **Windows le sait déjà**. La Game Bar tient sa propre liste
//! dans `HKCU\System\GameConfigStore\Children`, alimentée au premier lancement de
//! chaque jeu (chemin complet de l'exécutable, dossier de travail, dernier accès).
//! Relevé sur une machine réelle : 278 entrées, dont zéro navigateur, zéro Discord,
//! zéro éditeur de code — uniquement des jeux et leurs lanceurs. La précision de ce
//! classement est ce qui rend la détection publiable telle quelle.
//!
//! Les jeux du Microsoft Store et du Game Pass n'en font **pas** partie : ils ont leur
//! propre plateforme (`xbox`, cf. [`super::xbox`]), relevée dès leur installation. Un
//! exécutable rangé dans l'un d'eux n'est donc jamais « détecté », sinon le même jeu
//! apparaîtrait deux fois.
//!
//! # Ce qu'on en fait
//!
//! Le jeu devient une entrée de bibliothèque comme une autre (`detected_games.json`,
//! plateforme `detected`) : présence, « Récemment joué », fiche, favori, masquage et
//! « ne pas diffuser ce jeu » fonctionnent sans une ligne de plus. Le titre est deviné
//! à partir du dossier, puis **corrigé par IGDB** (qui fournit aussi la jaquette).

use super::normalize;
use crate::models::GameDto;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Dossiers techniques qu'on traverse sans s'arrêter : ils ne nomment pas le jeu.
const STOP_DIRS: &[&str] = &[
    "bin", "bin64", "binaries", "win64", "win32", "x64", "x86", "retail", "shipping", "content",
    "build", "release", "data", "client", "app", "game", "games64", "runtime", "jre", "jdk",
    // Dossier par défaut des projets Unreal : il nomme le moteur, pas le jeu.
    "shootergame",
];

/// Dossiers de rangement : on ne remonte jamais au-dessus, ils nomment une étagère
/// (« E:\Games »), pas un jeu.
const CONTAINER_DIRS: &[&str] = &[
    "games", "jeux", "program files", "program files (x86)", "programdata", "common", "steamapps",
    "steamlibrary", "windowsapps", "xboxgames", "appdata", "local", "locallow", "roaming", "users",
    "documents", "downloads", "desktop", "temp", "tmp", "wpsystem",
];

/// Exécutables à ne jamais prendre pour un jeu, même listés par la Game Bar : les
/// clients de launcher (qui tournent en permanence) et Torii lui-même.
const NOT_A_GAME: &[&str] = &[
    "steam.exe",
    "steamwebhelper.exe",
    "epicgameslauncher.exe",
    "epicwebhelper.exe",
    "galaxyclient.exe",
    "galaxyclienthelper.exe",
    "upc.exe",
    "ubisoftconnect.exe",
    "ubisoftgamelauncher.exe",
    "battle.net.exe",
    "agent.exe",
    "riotclientservices.exe",
    "riotclientux.exe",
    "eadesktop.exe",
    "eabackgroundservice.exe",
    "ealaunchhelper.exe",
    "torii.exe",
];

/// Fragments de nom qui trahissent un utilitaire embarqué avec le jeu (anti-triche,
/// rapport de plantage, désinstalleur…) plutôt que le jeu.
const NOISE: &[&str] = &[
    "crashhandler",
    "crashreport",
    "crashpad",
    "unins",
    "setup",
    "installer",
    "updater",
    "easyanticheat",
    "battleye",
    "vcredist",
    "dxsetup",
    "dotnet",
    "helper",
    "service",
];

/// Dossiers système : rien de ce qui vit là n'est un jeu.
const SYSTEM_ROOTS: &[&str] = &[
    "c:\\windows\\",
    "c:\\program files\\windowsapps\\microsoft.windows.",
];

// --- Persistance -----------------------------------------------------------------

fn store_path(config_dir: &Path) -> PathBuf {
    config_dir.join("detected_games.json")
}

fn ignore_path(config_dir: &Path) -> PathBuf {
    config_dir.join("detected_ignored.json")
}

/// Jeux dont le titre a été établi par les règles de reconnaissance actuelles, ou fixé à
/// la main : le rattrapage ([`a_reverifier`]) ne les redemande pas.
///
/// ⚠️ Le `_v1` est la version des règles de [`crate::metadata::igdb::recognize`] : les
/// durcir de nouveau, c'est passer en `_v2` pour que les jeux nommés avant soient revus.
fn verifies_path(config_dir: &Path) -> PathBuf {
    config_dir.join("detected_verifies_v1.json")
}

/// Les jeux détectés jusqu'ici (relus à chaque scan de bibliothèque).
pub fn scan(config_dir: &Path) -> Vec<GameDto> {
    let Ok(text) = fs::read_to_string(store_path(config_dir)) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<GameDto>>(&text).unwrap_or_default()
}

fn persist(config_dir: &Path, games: &[GameDto]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(games).map_err(|e| e.to_string())?;
    fs::create_dir_all(config_dir).map_err(|e| e.to_string())?;
    fs::write(store_path(config_dir), text).map_err(|e| e.to_string())
}

/// Exécutables que l'utilisateur a retirés de sa bibliothèque : on ne les redétecte pas.
fn ignored(config_dir: &Path) -> HashSet<String> {
    fs::read_to_string(ignore_path(config_dir))
        .ok()
        .and_then(|t| serde_json::from_str::<Vec<String>>(&t).ok())
        .unwrap_or_default()
        .into_iter()
        .collect()
}

/// Cet exécutable a-t-il déjà été refusé par l'utilisateur ? (« Retirer de la
/// bibliothèque » sur un jeu détecté.)
pub fn is_ignored(config_dir: &Path, exe: &str) -> bool {
    ignored(config_dir).contains(&normalize(exe))
}

/// Enregistre un jeu fraîchement détecté (ou rafraîchit celui qui porte le même id).
/// Renvoie `false` si l'exécutable est sur la liste des refusés.
///
/// Un jeu déjà connu ne prend que le nouvel exécutable et son dossier, et redevient installé :
/// son titre corrigé et sa fiche restent (le titre neuf n'est qu'une devinette).
pub fn remember(config_dir: &Path, game: &GameDto) -> bool {
    if ignored(config_dir).contains(&normalize(&game.launch_target)) {
        return false;
    }
    let mut games = scan(config_dir);
    match games.iter_mut().find(|g| g.id == game.id) {
        Some(existing) => {
            existing.launch_target = game.launch_target.clone();
            existing.install_dir = game.install_dir.clone();
            existing.installed = true;
        }
        None => games.push(game.clone()),
    }
    let _ = persist(config_dir, &games);
    true
}

/// Corrige un jeu détecté avec ce qu'IGDB a reconnu (vrai titre, jaquette, genre…).
///
/// 🔑 L'`id` ne bouge PAS, même quand le titre change : il sert de clé aux favoris, à
/// l'historique de session et à la présence en cours. Le recalculer orphelinerait tout.
pub fn refine(config_dir: &Path, id: &str, apply: impl FnOnce(&mut GameDto)) -> Option<GameDto> {
    let mut games = scan(config_dir);
    let game = games.iter_mut().find(|g| g.id == id)?;
    apply(game);
    let updated = game.clone();
    let _ = persist(config_dir, &games);
    Some(updated)
}

fn verifies(config_dir: &Path) -> HashSet<String> {
    fs::read_to_string(verifies_path(config_dir))
        .ok()
        .and_then(|t| serde_json::from_str::<Vec<String>>(&t).ok())
        .unwrap_or_default()
        .into_iter()
        .collect()
}

/// Jeux détectés dont le titre n'a pas encore été revu avec les règles de reconnaissance
/// actuelles.
///
/// 🔑 POURQUOI UN RATTRAPAGE. La reconnaissance ne tourne qu'une fois, à la découverte du
/// jeu : un nom donné par une version plus permissive reste donc pour toujours. Torii
/// 0.20.0 a ainsi baptisé Rainbow Six Siege du nom d'un DLC de 2001, et Genshin Impact de
/// celui d'une mise à jour.
pub fn a_reverifier(config_dir: &Path) -> Vec<GameDto> {
    let faits = verifies(config_dir);
    scan(config_dir).into_iter().filter(|g| !faits.contains(&g.id)).collect()
}

/// Retient que ces jeux ont été revus (cf. [`a_reverifier`]).
pub fn marquer_verifies(config_dir: &Path, ids: &[String]) {
    let mut faits: Vec<String> = verifies(config_dir).into_iter().collect();
    let avant = faits.len();
    for id in ids {
        if !faits.contains(id) {
            faits.push(id.clone());
        }
    }
    if faits.len() == avant {
        return;
    }
    faits.sort();
    if let Ok(text) = serde_json::to_string_pretty(&faits) {
        let _ = fs::create_dir_all(config_dir);
        let _ = fs::write(verifies_path(config_dir), text);
    }
}

/// Le titre que la détection avait deviné pour ce jeu, avant toute correction.
///
/// Redemandé à [`identify`] (même chemin, même fiche de la Game Bar, donc même titre)
/// tant qu'il retrouve le même jeu ; sinon tiré de l'`id`, qui en est le slug et ne
/// change jamais (`detected:rainbow-six` → « Rainbow Six »). Le slug perd la ponctuation,
/// mais la reconnaissance compare des noms normalisés, qui l'ignorent aussi.
pub fn titre_devine(game: &GameDto) -> String {
    if let Some(trouve) = identify(&game.launch_target).filter(|t| t.id == game.id) {
        return trouve.title;
    }
    let slug = game.id.strip_prefix("detected:").unwrap_or(&game.id);
    capitalise(&slug.split('-').filter(|m| !m.is_empty()).collect::<Vec<_>>().join(" "))
}

/// Nom du fichier lancé (« RainbowSix.exe »), qui aide IGDB à départager les jeux d'une
/// même série. `None` pour un moteur partagé : `javaw.exe` ne désigne aucun jeu.
pub fn executable(launch_target: &str) -> Option<String> {
    if runtime_partage(&normalize(launch_target)) {
        return None;
    }
    // Découpe à la main plutôt que `Path::file_name` : le chemin est Windows, les tests
    // tournent aussi ailleurs.
    let file = launch_target.trim().rsplit(['\\', '/']).next()?;
    file.to_lowercase().ends_with(".exe").then(|| file.to_string())
}

/// Corrige à la main un jeu détecté (titre deviné à côté de la plaque, jaquette
/// choisie sur le disque…). Même contrat que [`super::manual::update`] : l'`id` ne
/// bouge pas, la liste à jour est renvoyée.
pub fn update(
    config_dir: &Path,
    id: &str,
    input: super::manual::ManualInput,
) -> Result<Vec<GameDto>, String> {
    let mut games = scan(config_dir);
    let game = games
        .iter_mut()
        .find(|g| g.id == id)
        .ok_or_else(|| if crate::locale::en() { format!("Detected game not found: {id}") } else { format!("Jeu détecté introuvable : {id}") })?;
    super::manual::appliquer(game, input)?;
    persist(config_dir, &games)?;
    // Un titre fixé à la main n'a pas à être revu par la reconnaissance.
    marquer_verifies(config_dir, &[id.to_string()]);
    Ok(games)
}

/// Retire un jeu détecté de la bibliothèque **et** de la détection : son exécutable
/// rejoint la liste des refusés, sans quoi la partie suivante le ferait revenir.
pub fn forget(config_dir: &Path, id: &str) -> Result<Vec<GameDto>, String> {
    let mut games = scan(config_dir);
    let Some(pos) = games.iter().position(|g| g.id == id) else {
        return Ok(games);
    };
    let exe = normalize(&games.remove(pos).launch_target);

    let mut refused: Vec<String> = ignored(config_dir).into_iter().collect();
    if !exe.is_empty() && !refused.contains(&exe) {
        refused.push(exe);
        if let Ok(text) = serde_json::to_string_pretty(&refused) {
            let _ = fs::write(ignore_path(config_dir), text);
        }
    }
    persist(config_dir, &games)?;
    Ok(games)
}

/// Un exécutable refusé (« Ce n'est pas un jeu, l'oublier »), tel que les Réglages le montrent
/// pour qu'on puisse revenir sur un refus.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JeuOublie {
    /// Chemin de l'exécutable, avec sa casse d'origine quand Windows la connaît encore.
    pub exe: String,
    pub titre: String,
    /// L'exécutable est-il encore sur le disque ?
    pub present: bool,
}

/// Les exécutables refusés, triés par titre.
///
/// La liste des refusés ne garde que des chemins en minuscules : la Game Bar, qui se souvient
/// des jeux même désinstallés, rend la casse d'origine (et un meilleur titre) quand elle peut.
pub fn oublies(config_dir: &Path) -> Vec<JeuOublie> {
    let refuses = ignored(config_dir);
    if refuses.is_empty() {
        return Vec::new();
    }
    let casse: HashMap<String, String> = executables_de_la_game_bar()
        .into_iter()
        .map(|exe| (normalize(&exe), exe))
        .collect();
    let mut jeux: Vec<JeuOublie> = refuses
        .into_iter()
        .map(|cle| {
            let exe = casse.get(&cle).cloned().unwrap_or(cle);
            let titre = reconstituer(&exe).title;
            let present = Path::new(&exe).is_file();
            JeuOublie { exe, titre, present }
        })
        .collect();
    jeux.sort_by(|a, b| a.titre.to_lowercase().cmp(&b.titre.to_lowercase()).then_with(|| a.exe.cmp(&b.exe)));
    jeux
}

/// Revient sur un refus : l'exécutable quitte la liste des refusés et le jeu rentre dans la
/// bibliothèque — « Pas installé » si l'exécutable n'est plus là (cf. [`super::hors_launcher`]).
/// Son titre, deviné du chemin, sera revu par la reconnaissance comme celui d'un jeu neuf.
/// Renvoie le jeu remis (ou celui qui portait déjà son id).
pub fn remettre(config_dir: &Path, exe: &str) -> Result<GameDto, String> {
    let cle = normalize(exe);
    let mut refuses: Vec<String> = ignored(config_dir).into_iter().filter(|e| e != &cle).collect();
    refuses.sort();
    let texte = serde_json::to_string_pretty(&refuses).map_err(|e| e.to_string())?;
    fs::write(ignore_path(config_dir), texte).map_err(|e| e.to_string())?;

    let game = reconstituer(exe);
    let mut games = scan(config_dir);
    if let Some(deja) = games.iter().find(|g| g.id == game.id) {
        return Ok(deja.clone());
    }
    games.push(game.clone());
    persist(config_dir, &games)?;
    Ok(game)
}

/// Écrit un jeu détecté tel quel (le remplace s'il existe), et ôte son exécutable des refusés.
/// Pour ce qui vient du compte Torii (cf. `hors_launcher_compte`) : un autre PC le garde, ce
/// n'est donc pas un refus à tenir ici.
pub fn deposer(config_dir: &Path, game: GameDto) -> Result<(), String> {
    let cle = normalize(&game.launch_target);
    let refuses = ignored(config_dir);
    if refuses.contains(&cle) {
        let mut reste: Vec<String> = refuses.into_iter().filter(|e| e != &cle).collect();
        reste.sort();
        let texte = serde_json::to_string_pretty(&reste).map_err(|e| e.to_string())?;
        fs::write(ignore_path(config_dir), texte).map_err(|e| e.to_string())?;
    }
    let mut games = scan(config_dir);
    match games.iter_mut().find(|g| g.id == game.id) {
        Some(existant) => *existant = game,
        None => games.push(game),
    }
    persist(config_dir, &games)
}

/// Le jeu d'un exécutable, même disparu ou inconnu de la Game Bar : [`identify`] quand il le
/// reconnaît, sinon le titre et le dossier tirés du chemin.
fn reconstituer(exe: &str) -> GameDto {
    let mut game = identify(exe).unwrap_or_else(|| {
        let (titre, root) = title_and_root(exe);
        let titre = if titre.trim().is_empty() { nom_lisible(exe) } else { titre };
        GameDto {
            id: format!("detected:{}", slug(&titre)),
            title: titre,
            platform: "detected".into(),
            installed: true,
            install_dir: Some(root),
            launch_target: exe.to_string(),
            ..Default::default()
        }
    });
    // Un chemin gardé en minuscules donne un titre en minuscules : « Red Dead Redemption 2 »
    // se lit mieux que « red dead redemption 2 », en attendant la reconnaissance. L'id, tiré
    // du titre en minuscules, n'en change pas.
    if game.title == game.title.to_lowercase() {
        game.title = capitalise(&game.title);
    }
    game
}

/// Efface des jeux détectés qui n'auraient jamais dû l'être — un sosie repéré pendant
/// que la bibliothèque était en retard d'un scan (jeu acheté puis lancé dans la foulée
/// depuis son launcher). Appelé par [`super::scan_all`].
///
/// ⚠️ Contrairement à [`forget`], l'exécutable ne rejoint **pas** la liste des refusés :
/// ici le jeu n'est pas indésirable, il est simplement déjà connu par ailleurs. L'ajouter
/// aux refusés empêcherait une détection légitime le jour où il serait désinstallé du
/// launcher tout en restant sur le disque.
pub fn purger(config_dir: &Path, ids: &[String]) {
    let mut games = scan(config_dir);
    let avant = games.len();
    games.retain(|g| !ids.contains(&g.id));
    if games.len() != avant {
        let _ = persist(config_dir, &games);
    }
}

// --- Reconnaissance ---------------------------------------------------------------

/// Un exécutable inconnu du scan de bibliothèque : est-ce un jeu, et lequel ?
/// `None` = ce n'est pas un jeu (ou on n'en sait rien, ce qui revient au même).
pub fn identify(exe: &str) -> Option<GameDto> {
    let path = normalize(exe);
    if !plausible(&path) {
        return None;
    }
    // Jeu du Store ou du Game Pass : c'est la plateforme `xbox` qui le connaît. Le
    // surveillant le retrouve par son paquet dès que la bibliothèque l'a relevé.
    if super::xbox::dans_un_jeu_du_store(exe) {
        return None;
    }
    let fiche = game_bar_entry(&path)?;

    let (title, root) = match runtime_partage(&path) {
        // Moteur partagé (une machine virtuelle Java, un interpréteur…) : le chemin ne
        // nomme que le moteur, jamais le jeu. Windows, lui, retient de quoi trancher —
        // pour Minecraft, `Arguments = minecraft`. Sans cette indication, on s'abstient.
        true => (fiche.nom()?, exe.to_string()),
        false => {
            let (devine, root) = title_and_root(exe);
            // Le titre de la Game Bar, quand il existe, vaut mieux qu'une devinette.
            (fiche.title.clone().filter(|t| !t.is_empty()).unwrap_or(devine), root)
        }
    };
    if title.is_empty() {
        return None;
    }
    Some(GameDto {
        id: format!("detected:{}", slug(&title)),
        title,
        platform: "detected".into(),
        installed: true,
        install_dir: Some(root),
        launch_target: exe.to_string(),
        ..Default::default()
    })
}

/// Exécutables qui ne sont qu'un **moteur d'exécution** : le même fichier fait tourner
/// n'importe quel jeu, donc ni son nom ni son dossier n'apprennent quoi que ce soit.
fn runtime_partage(path: &str) -> bool {
    const MOTEURS: &[&str] = &["java.exe", "javaw.exe", "python.exe", "pythonw.exe", "node.exe"];
    let file = path.rsplit('\\').next().unwrap_or_default();
    MOTEURS.contains(&file)
}

/// Cet exécutable a-t-il seulement le profil d'un jeu ? Sert au surveillant à décider
/// quels process inconnus valent la peine d'être rejugés au passage suivant : sans ce
/// tri, il garderait sous le coude chaque onglet de navigateur qui s'ouvre.
///
/// Répondre `true` ne dit rien de plus que « ce n'est pas exclu d'office » — seule
/// [`identify`] tranche.
pub fn peut_etre_un_jeu(exe: &str) -> bool {
    plausible(&normalize(exe))
}

/// Titre et dossier d'un exécutable **choisi à la main** (ajout manuel).
///
/// Même savoir-faire que pour un jeu détecté — le titre de la Game Bar quand Windows
/// connaît le jeu, sinon le nom tiré du dossier — mais sans le filtre « est-ce un jeu ? » :
/// ici c'est l'utilisateur qui l'affirme.
///
/// Le dossier est `None` quand on ne peut pas en désigner un sans risque : exécutable posé
/// directement sur une étagère (`E:\Games\jeu.exe`, le Bureau…) ou moteur partagé
/// (`javaw.exe`). Le surveillant de process rattache un process à un jeu par préfixe de
/// chemin : un dossier trop large ferait passer les voisins pour ce jeu.
pub(crate) fn decrire(exe: &str) -> (String, Option<String>) {
    let path = normalize(exe);
    let fiche = game_bar_entry(&path).unwrap_or_default();
    if runtime_partage(&path) {
        let titre = fiche.nom().unwrap_or_else(|| nom_lisible(exe));
        return (titre, None);
    }
    let (devine, racine) = title_and_root(exe);
    let titre = fiche.title.filter(|t| !t.trim().is_empty()).unwrap_or(devine);
    let dossier = Path::new(&racine);
    let sur = dossier.is_dir() && !est_une_etagere(dossier);
    (titre, sur.then_some(racine))
}

/// Nom présentable d'un fichier, sans son extension (`Moria-Win64-Shipping.exe` → « Moria »).
pub(crate) fn nom_lisible(fichier: &str) -> String {
    let stem = Path::new(fichier)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    pretty(&stem)
}

/// Le dossier d'un jeu dont on connaît le **titre** : l'ancêtre le plus haut de
/// l'exécutable qui porte ce nom, sans jamais franchir une étagère.
///
/// Sert quand le titre vient d'un humain (nom d'un raccourci, titre validé dans le
/// formulaire) : il désigne alors le dossier mieux que le nom de l'exécutable. Un jeu
/// lancé par `…\Soulframe\Downloaded\Public\Tools\Launcher.exe` vit dans `…\Soulframe`,
/// et c'est là que tournera son vrai process — pas dans `Tools`.
///
/// ⚠️ Le dossier doit contenir tout le titre (« Genshin Impact game »), ou en être au
/// moins la moitié (« Soulframe » pour « Soulframe Preludes »). Sans ce seuil, le `bin`
/// d'un autre jeu passerait pour le dossier de « Robin Hood ».
pub(crate) fn dossier_nomme(exe: &str, titre: &str) -> Option<String> {
    let cle_titre = norm(titre);
    if cle_titre.len() < 3 {
        return None;
    }
    let mut trouve: Option<&Path> = None;
    for dir in Path::new(exe).ancestors().skip(1) {
        if est_une_etagere(dir) {
            break;
        }
        let cle = norm(&dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
        let porte_le_titre = cle.contains(&cle_titre)
            || (cle.len() >= 3 && cle.len() * 2 >= cle_titre.len() && cle_titre.contains(&cle));
        if porte_le_titre {
            trouve = Some(dir);
        }
    }
    trouve.map(|d| d.to_string_lossy().to_string())
}

/// Ce dossier est-il un rangement commun à plusieurs jeux (ou la racine d'un disque) ?
pub(crate) fn est_une_etagere(dir: &Path) -> bool {
    match dir.file_name() {
        Some(nom) => CONTAINER_DIRS.contains(&nom.to_string_lossy().to_lowercase().as_str()),
        None => true,
    }
}

/// Écarte d'emblée ce qui ne peut pas être un jeu : dossiers système, clients de
/// launcher, utilitaires embarqués.
fn plausible(path: &str) -> bool {
    if !path.ends_with(".exe") || SYSTEM_ROOTS.iter().any(|r| path.starts_with(r)) {
        return false;
    }
    let file = path.rsplit('\\').next().unwrap_or_default();
    if NOT_A_GAME.contains(&file) {
        return false;
    }
    let stem = file.trim_end_matches(".exe");
    !NOISE.iter().any(|n| stem.contains(n))
}

/// Ce que la Game Bar retient d'un jeu. `Arguments` est la pièce décisive pour les
/// moteurs partagés : le même `javaw.exe` sert à tous les jeux Java, et Windows y note
/// `minecraft`.
#[derive(Clone, Default)]
struct FicheGameBar {
    title: Option<String>,
    arguments: Option<String>,
}

impl FicheGameBar {
    /// Nom du jeu tel que Windows le connaît : son titre, sinon son argument — refusé
    /// s'il ressemble à autre chose qu'un nom (chemin, ligne de commande entière).
    fn nom(&self) -> Option<String> {
        let brut = self
            .title
            .clone()
            .filter(|t| !t.trim().is_empty())
            .or_else(|| self.arguments.clone())?;
        let brut = brut.trim();
        if brut.is_empty() || brut.len() > 40 || brut.contains(['\\', '/', '-']) {
            return None;
        }
        Some(capitalise(&pretty(brut)))
    }
}

/// Première lettre de chaque mot en majuscule (`minecraft` → « Minecraft ») : un
/// argument de ligne de commande n'est pas écrit pour être lu.
fn capitalise(s: &str) -> String {
    s.split(' ')
        .map(|mot| {
            let mut c = mot.chars();
            match c.next() {
                Some(p) => p.to_uppercase().collect::<String>() + c.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Fiche de la Game Bar pour cet exécutable, si Windows le tient pour un jeu.
fn game_bar_entry(path: &str) -> Option<FicheGameBar> {
    if let Some(fiche) = index_get(path) {
        return Some(fiche);
    }
    // L'entrée de la Game Bar naît au **premier** lancement du jeu : si notre index
    // date d'avant, il ne peut pas la connaître. On le rafraîchit une fois avant de
    // conclure que ce n'en est pas un.
    refresh_index();
    index_get(path)
}

/// Index des exécutables classés « jeu » par Windows, avec l'instant de sa lecture.
struct Index {
    exes: HashMap<String, FicheGameBar>,
    read_at: Instant,
}

/// Délai minimal entre deux lectures du registre (une lecture = quelques centaines de
/// sous-clés : négligeable, mais inutile à répéter à chaque process qui démarre).
const INDEX_TTL: Duration = Duration::from_secs(30);

fn index() -> &'static Mutex<Option<Index>> {
    static INDEX: Mutex<Option<Index>> = Mutex::new(None);
    &INDEX
}

fn index_get(path: &str) -> Option<FicheGameBar> {
    index()
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().and_then(|idx| idx.exes.get(path).cloned()))
}

fn refresh_index() {
    let Ok(mut slot) = index().lock() else { return };
    if slot.as_ref().is_some_and(|idx| idx.read_at.elapsed() < INDEX_TTL) {
        return;
    }
    *slot = Some(Index {
        exes: game_bar_entries(),
        read_at: Instant::now(),
    });
}

/// Fiches de la Game Bar, indexées par chemin d'exécutable normalisé.
#[cfg(windows)]
fn game_bar_entries() -> HashMap<String, FicheGameBar> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let mut out = HashMap::new();
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let Ok(children) = hkcu.open_subkey(r"System\GameConfigStore\Children") else {
        return out;
    };
    for child in children.enum_keys().flatten() {
        let Ok(entry) = children.open_subkey(&child) else {
            continue;
        };
        let path: String = entry.get_value("MatchedExeFullPath").unwrap_or_default();
        if path.is_empty() {
            continue;
        }
        out.insert(
            normalize(&path),
            FicheGameBar {
                title: entry.get_value("Title").ok(),
                arguments: entry.get_value("Arguments").ok(),
            },
        );
    }
    out
}

#[cfg(not(windows))]
fn game_bar_entries() -> HashMap<String, FicheGameBar> {
    HashMap::new()
}

/// Exécutables que la Game Bar tient pour des jeux, avec leur chemin **tel que Windows
/// l'écrit** (l'index de [`game_bar_entries`] est en minuscules : bon pour comparer, pas
/// pour afficher ni pour lancer).
#[cfg(windows)]
pub(crate) fn executables_de_la_game_bar() -> Vec<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let Ok(children) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"System\GameConfigStore\Children") else {
        return Vec::new();
    };
    children
        .enum_keys()
        .flatten()
        .filter_map(|child| children.open_subkey(&child).ok()?.get_value::<String, _>("MatchedExeFullPath").ok())
        .filter(|p| !p.is_empty())
        .collect()
}

#[cfg(not(windows))]
pub(crate) fn executables_de_la_game_bar() -> Vec<String> {
    Vec::new()
}

// --- Titre et dossier du jeu ------------------------------------------------------

/// Devine le nom du jeu et son dossier racine à partir du chemin de l'exécutable.
///
/// On remonte les dossiers en sautant les étages techniques (`Binaries\Win64`…) et on
/// s'arrête net sur une étagère (`E:\Games`). Le dossier retenu est celui qui **parle
/// du même jeu que l'exécutable** (`Genshin Impact game` ↔ `GenshinImpact.exe`), sinon
/// le dernier dossier parlant rencontré.
fn title_and_root(exe: &str) -> (String, String) {
    let path = Path::new(exe);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let stem_key = norm(&pretty(&stem));

    let mut chosen: Option<&Path> = None;
    let mut last_speaking: Option<&Path> = None;
    for dir in path.ancestors().skip(1) {
        // Plus de nom = racine du disque : on ne remonte pas plus haut.
        let Some(name) = dir.file_name().map(|n| n.to_string_lossy().to_lowercase()) else {
            break;
        };
        if CONTAINER_DIRS.contains(&name.as_str()) {
            break;
        }
        if STOP_DIRS.contains(&name.as_str()) {
            continue;
        }
        let key = norm(&name);
        if !stem_key.is_empty() && !key.is_empty() && (key.contains(&stem_key) || stem_key.contains(&key)) {
            chosen = Some(dir);
            break;
        }
        if last_speaking.is_none() {
            last_speaking = Some(dir);
        }
    }

    let dir = chosen.or(last_speaking);
    let par_dossier = dir
        .and_then(|d| d.file_name())
        .map(|n| pretty(&n.to_string_lossy()))
        .filter(|t| !t.is_empty());
    let par_exe = pretty(&stem);

    // Aucun dossier ne parle du jeu : on garde le nom le plus informatif des deux.
    // « …\AppData\Local\Ubisoft\r6s\RainbowSix.exe » doit donner « Rainbow Six », pas
    // « r6s » — un dossier peut être un nom de code, l'exécutable presque jamais.
    let title = match par_dossier {
        Some(d) if chosen.is_some() => d,
        Some(d) if lettres(&d) >= lettres(&par_exe) => d,
        Some(_) | None => par_exe,
    };

    // Racine surveillée : le dossier du jeu, à défaut celui de l'exécutable, à défaut
    // l'exécutable lui-même (jamais une étagère : on y verrait passer les voisins).
    let root = dir
        .or_else(|| path.parent())
        .map(|d| d.to_string_lossy().to_string())
        .unwrap_or_else(|| exe.to_string());

    (title, root)
}

/// Rend un nom de dossier ou d'exécutable présentable :
/// `GenshinImpact` → « Genshin Impact », `ONCE_HUMAN` → « Once Human »,
/// `Moria-Win64-Shipping` → « Moria », `Genshin Impact game` → « Genshin Impact ».
fn pretty(raw: &str) -> String {
    // Séparateurs → espaces, puis coupe les collages `motMot` (mais pas les sigles).
    let flat: String = raw
        .chars()
        .map(|c| if matches!(c, '_' | '-' | '.') { ' ' } else { c })
        .collect();
    let chars: Vec<char> = flat.chars().collect();
    let mut spaced = String::new();
    for (i, c) in chars.iter().enumerate() {
        let prev = i.checked_sub(1).map(|p| chars[p]);
        let next = chars.get(i + 1).copied();
        let coupe = c.is_uppercase()
            && match (prev, next) {
                // « ...tI » : une majuscule qui suit une minuscule ouvre un mot.
                (Some(p), _) if p.is_lowercase() || p.is_numeric() => true,
                // « XCOMGame » : dernière majuscule d'un sigle, suivie d'un mot.
                (Some(p), Some(n)) if p.is_uppercase() && n.is_lowercase() => true,
                _ => false,
            };
        if coupe && !spaced.is_empty() && !spaced.ends_with(' ') {
            spaced.push(' ');
        }
        spaced.push(*c);
    }

    // Mots parasites en fin de nom : `Skyrim Win64` → « Skyrim ». Jamais le premier mot,
    // sinon « Game Dev Tycoon » se ferait décapiter.
    const JUNK: &[&str] = &[
        "win64", "win32", "x64", "x86", "shipping", "game", "exe", "launcher", "client",
        // Variantes de rendu : « RainbowSix_Vulkan » et « RainbowSix » sont le même jeu.
        "vulkan", "dx9", "dx11", "dx12", "d3d11", "d3d12", "opengl", "debug", "final",
    ];
    let mut mots: Vec<&str> = spaced.split_whitespace().collect();
    while mots.len() > 1 && JUNK.contains(&mots[mots.len() - 1].to_lowercase().as_str()) {
        mots.pop();
    }
    let titre = mots.join(" ");

    // Plusieurs mots tout en majuscules (`ONCE HUMAN`) : on capitalise — c'est un nom de
    // fichier, pas un cri. Un mot seul est laissé tel quel : c'est souvent un sigle (XCOM, ARK).
    if titre.contains(' ') && titre == titre.to_uppercase() {
        return titre
            .split(' ')
            .map(|m| {
                let mut c = m.chars();
                match c.next() {
                    Some(first) => {
                        first.to_uppercase().collect::<String>() + &c.as_str().to_lowercase()
                    }
                    None => String::new(),
                }
            })
            .collect::<Vec<_>>()
            .join(" ");
    }
    titre
}

/// Nombre de lettres d'un nom : mesure grossière de ce qu'il apprend (« r6s » = 2,
/// « Rainbow Six » = 10).
fn lettres(s: &str) -> usize {
    s.chars().filter(|c| c.is_alphabetic()).count()
}

/// Identifiant stable dérivé du titre (même règle que les jeux manuels).
fn slug(title: &str) -> String {
    title
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect()
}

/// Clé de comparaison : alphanumérique en minuscules.
fn norm(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

// `normalize` vient de `platforms` : il n'existe qu'UNE façon de comparer un chemin dans
// l'application. La copie locale d'avant ne coupait pas le `\` final — sans conséquence
// sur un exécutable, mais c'est précisément par ce genre d'écart qu'un chemin cesse de
// correspondre d'un module à l'autre.

#[cfg(test)]
mod tests {
    use super::*;

    /// Ce que le rattrapage donne à la reconnaissance : le titre deviné d'origine et le
    /// nom de l'exécutable.
    #[test]
    fn le_rattrapage_retrouve_le_titre_devine() {
        let jeu = GameDto {
            id: "detected:rainbow-six".into(),
            title: "Tom Clancy's Rainbow Six: Take-Down - Missions in Korea".into(),
            // Aucune fiche de la Game Bar pour ce chemin : le titre vient de l'id.
            launch_target: r"Z:\nulle-part\r6s\RainbowSix.exe".into(),
            ..Default::default()
        };
        assert_eq!(titre_devine(&jeu), "Rainbow Six");

        assert_eq!(executable(&jeu.launch_target).as_deref(), Some("RainbowSix.exe"));
        // Un moteur partagé ne désigne aucun jeu.
        assert_eq!(executable(r"C:\Java\bin\javaw.exe"), None);
        assert_eq!(executable("steam://rungameid/1"), None);
    }

    #[test]
    fn le_marqueur_retient_les_jeux_revus() {
        let dir = std::env::temp_dir().join(format!("torii-verifies-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let jeu = |id: &str| GameDto { id: id.into(), ..Default::default() };
        persist(&dir, &[jeu("detected:a"), jeu("detected:b")]).unwrap();
        assert_eq!(a_reverifier(&dir).len(), 2);

        marquer_verifies(&dir, &["detected:a".into()]);
        marquer_verifies(&dir, &["detected:a".into()]);
        let restants: Vec<String> = a_reverifier(&dir).into_iter().map(|g| g.id).collect();
        assert_eq!(restants, ["detected:b"]);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Un jeu oublié par erreur (et désinstallé depuis) se retrouve dans les Réglages, et revient.
    #[test]
    fn un_jeu_oublie_peut_revenir() {
        let dir = std::env::temp_dir().join(format!("torii-oublies-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let exe = r"E:\Games\Red Dead Redemption 2\RDR2.exe";
        let rdr2 = GameDto {
            id: "detected:red-dead-redemption-2".into(),
            title: "Red Dead Redemption 2".into(),
            platform: "detected".into(),
            launch_target: exe.into(),
            ..Default::default()
        };
        persist(&dir, &[rdr2]).unwrap();
        forget(&dir, "detected:red-dead-redemption-2").unwrap();
        assert!(scan(&dir).is_empty());
        assert!(!remember(&dir, &identify_ou_pas(exe)), "refusé : la détection ne le reprend plus");

        let liste = oublies(&dir);
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].titre, "Red Dead Redemption 2", "titre tiré du chemin en minuscules, remis en forme");
        assert!(!liste[0].present);

        let jeu = remettre(&dir, &liste[0].exe).unwrap();
        assert_eq!(jeu.id, "detected:red-dead-redemption-2", "même id qu'avant : favoris et sessions retrouvés");
        assert_eq!(scan(&dir).len(), 1);
        assert!(oublies(&dir).is_empty());
        assert!(!is_ignored(&dir, exe));
        // Remettre deux fois ne fait pas de doublon.
        remettre(&dir, exe).unwrap();
        assert_eq!(scan(&dir).len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    fn identify_ou_pas(exe: &str) -> GameDto {
        GameDto { id: "detected:x".into(), launch_target: exe.into(), ..Default::default() }
    }

    #[test]
    fn devine_titre_et_dossier() {
        // Le dossier parle du même jeu que l'exécutable : c'est lui qui nomme.
        let (titre, dossier) = title_and_root(r"E:\Games\Genshin Impact game\GenshinImpact.exe");
        assert_eq!(titre, "Genshin Impact");
        assert_eq!(dossier, r"E:\Games\Genshin Impact game");

        // Étages techniques traversés, étagère « Games » jamais franchie.
        let (titre, dossier) =
            title_and_root(r"E:\Games\ReturnToMoria\Moria\Binaries\Win64\Moria-Win64-Shipping.exe");
        assert_eq!(titre, "Moria");
        assert_eq!(dossier, r"E:\Games\ReturnToMoria\Moria");

        // Dossier du publieur au-dessus : on garde celui qui porte le nom du jeu.
        let (titre, _) = title_and_root(r"C:\Users\x\AppData\Local\Ankama\Dofus\Dofus.exe");
        assert_eq!(titre, "Dofus");

        // Dossier en nom de code : l'exécutable en apprend davantage. Les deux
        // installations de Rainbow Six retombent ainsi sur un seul et même jeu.
        let (titre, _) = title_and_root(r"C:\Users\x\AppData\Local\Ubisoft\r6s\RainbowSix.exe");
        assert_eq!(titre, "Rainbow Six");
        let (jumeau, _) =
            title_and_root(r"C:\Users\x\AppData\Local\Ubisoft\r6siege\RainbowSix_Vulkan.exe");
        assert_eq!(jumeau, titre);
    }

    /// Ajout manuel : un exécutable posé à même une étagère n'a pas de dossier à lui.
    #[test]
    fn une_etagere_n_est_pas_le_dossier_d_un_jeu() {
        assert!(est_une_etagere(Path::new(r"E:\Games")));
        assert!(est_une_etagere(Path::new(r"C:\Users\x\Desktop")));
        assert!(est_une_etagere(Path::new(r"E:\")));
        assert!(!est_une_etagere(Path::new(r"E:\Games\Genshin Impact game")));

        assert_eq!(nom_lisible(r"E:\Games\Moria\Moria-Win64-Shipping.exe"), "Moria");
        assert_eq!(nom_lisible(r"C:\Users\x\Desktop\Genshin Impact.lnk"), "Genshin Impact");
    }

    /// Un titre donné par un humain désigne le dossier mieux que le nom de l'exécutable.
    #[test]
    fn le_titre_designe_le_dossier_du_jeu() {
        // Le lanceur vit trois étages sous le jeu : c'est le jeu entier qu'il faut surveiller.
        assert_eq!(
            dossier_nomme(r"C:\Users\x\AppData\Local\Soulframe\Downloaded\Public\Tools\Launcher.exe", "Soulframe").as_deref(),
            Some(r"C:\Users\x\AppData\Local\Soulframe"),
        );
        // Deux dossiers au nom du jeu : le plus haut couvre l'autre.
        assert_eq!(
            dossier_nomme(r"E:\Games\ReturnToMoria\Moria\Binaries\Win64\Moria-Win64-Shipping.exe", "Moria").as_deref(),
            Some(r"E:\Games\ReturnToMoria"),
        );
        // Jamais l'étagère, même si elle porte le mot ; et rien si aucun dossier ne parle du jeu.
        assert_eq!(dossier_nomme(r"E:\Games\jeu.exe", "Games").as_deref(), None);
        assert_eq!(dossier_nomme(r"E:\Games\Portage\portage.exe", "The Legend of Zelda").as_deref(), None);
        assert_eq!(dossier_nomme(r"E:\Games\Go\go.exe", "Go").as_deref(), None);
        // Un dossier technique dont le nom se retrouve par hasard dans le titre ne compte pas.
        assert_eq!(dossier_nomme(r"E:\Games\Divers\bin\robin.exe", "Robin Hood").as_deref(), None);
        assert_eq!(
            dossier_nomme(r"E:\Games\Soulframe\Launcher.exe", "Soulframe Preludes").as_deref(),
            Some(r"E:\Games\Soulframe"),
        );
    }

    #[test]
    fn nettoie_les_noms_de_fichier() {
        assert_eq!(pretty("GenshinImpact"), "Genshin Impact");
        assert_eq!(pretty("ONCE_HUMAN"), "Once Human");
        assert_eq!(pretty("DeadByDaylight"), "Dead By Daylight");
        assert_eq!(pretty("Skull and Bones"), "Skull and Bones");
        // Sigle préservé, et le « Game » final tombe comme tout mot parasite.
        assert_eq!(pretty("XCOMGame"), "XCOM");
        assert_eq!(pretty("Moria-Win64-Shipping"), "Moria");
    }

    /// Minecraft tourne dans une machine virtuelle Java : le chemin ne mène qu'au
    /// moteur (« java-runtime-gamma »), et c'est Windows qui sait quel jeu y tourne.
    #[test]
    fn nomme_les_jeux_des_moteurs_partages() {
        let jvm = r"e:\wpsystem\...\packages\microsoft.4297127d64ec6_8wekyb3d8bbwe\localcache\local\runtime\java-runtime-gamma\windows-x64\java-runtime-gamma\bin\javaw.exe";
        assert!(runtime_partage(jvm));
        assert!(!runtime_partage(r"e:\games\far cry 4\farcry4.exe"));

        let fiche = FicheGameBar { title: None, arguments: Some("minecraft".into()) };
        assert_eq!(fiche.nom().as_deref(), Some("Minecraft"));

        // Le titre de la Game Bar prime sur l'argument quand il existe.
        let fiche = FicheGameBar {
            title: Some("Minecraft Legends".into()),
            arguments: Some("minecraft".into()),
        };
        assert_eq!(fiche.nom().as_deref(), Some("Minecraft Legends"));

        // Une vraie ligne de commande n'est pas un nom de jeu : on préfère s'abstenir.
        let fiche = FicheGameBar {
            title: None,
            arguments: Some(r"-jar C:\jeux\truc.jar --fullscreen".into()),
        };
        assert_eq!(fiche.nom(), None);
        assert_eq!(FicheGameBar::default().nom(), None);
    }

    #[test]
    fn ecarte_ce_qui_nest_pas_un_jeu() {
        assert!(!plausible(r"c:\windows\system32\notepad.exe"));
        assert!(!plausible(r"e:\steam\steam.exe"));
        assert!(!plausible(r"e:\games\portal 2\crashhandler.exe"));
        assert!(!plausible(r"e:\games\portal 2\readme.txt"));
        assert!(plausible(r"e:\games\portal 2\portal2.exe"));
    }
}
