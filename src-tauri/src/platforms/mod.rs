pub mod detected;
pub mod epic;
pub mod gog;
pub mod hors_launcher;
pub mod id_set;
pub mod library_cache;
pub mod manual;
pub mod playhistory;
pub mod raccourci;
pub mod riot;
pub mod steam;
pub mod suggestions;
pub mod ubisoft;
pub mod wishlist;
pub mod xbox;

use crate::models::GameDto;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::Mutex;

/// Chemin comparable : minuscules, séparateurs Windows, sans `\` final.
pub(crate) fn normalize(path: &str) -> String {
    let p = path.to_lowercase().replace('/', "\\");
    p.trim_end_matches('\\').to_string()
}

/// `path` est-il la racine elle-même ou un fichier dessous ? Le `\` évite qu'un dossier
/// voisin au nom plus long (« Portal 2 Demo ») ne passe pour le jeu (« Portal 2 »).
///
/// 🔑 **Une seule définition pour toute l'application.** Le surveillant de process s'en
/// sert pour rattacher un exécutable à un jeu ; `scan_all` pour écarter un sosie « hors
/// launcher ». Deux versions qui divergeraient d'un `\` feraient que l'une déclare hors
/// launcher ce que l'autre reconnaît — et le doublon reviendrait par la fenêtre.
pub(crate) fn sous(path: &str, root: &str) -> bool {
    path == root || path.starts_with(&format!("{root}\\"))
}

/// Les jeux **installés**, relevés à l'instant sur le disque : manifestes Steam et Epic,
/// registre GOG, Riot, Ubisoft, paquets du Microsoft Store et du Game Pass.
///
/// 🔑 Isolée de [`scan_all`] parce qu'elle ne coûte **aucun appel réseau** — que du
/// système de fichiers et du registre. C'est ce qui permet de la rejouer seule, au moment
/// précis où un exécutable inconnu démarre, pour savoir s'il appartient à un jeu installé
/// depuis le dernier scan (cf. `procwatch::jeu_de_launcher_frais`). Un vrai
/// rafraîchissement de bibliothèque, lui, interroge Steam, GOG et Epic en ligne : hors de
/// question de le déclencher au lancement d'une partie.
pub fn scan_installed() -> Vec<GameDto> {
    steam::scan()
        .into_iter()
        .chain(epic::scan())
        .chain(gog::scan())
        .chain(riot::scan())
        .chain(ubisoft::scan())
        .chain(xbox::scan())
        .collect()
}

/// Ce que cette machine dit de la bibliothèque, relu **sans aucun appel réseau** : les
/// jeux installés, et les possédés que l'on garde sur le disque — cache d'Ubisoft
/// Connect, instantanés EA, Battle.net et Xbox (croisés avec ce qui est installé).
///
/// 🔑 C'est tout ce que la veille de la bibliothèque relit toutes les 10 s
/// (`libwatch`) : un jeu installé, désinstallé ou téléchargé y change forcément
/// quelque chose, sans qu'on redemande quoi que ce soit à Steam, GOG ou Epic.
pub struct ReleveLocal {
    installes: Vec<GameDto>,
    possedes: Vec<GameDto>,
    /// Jeux hors launcher (manuels, détectés) et leur présence sur le disque : un
    /// exécutable qui disparaît ou revient change la bibliothèque comme un jeu de launcher
    /// qu'on désinstalle ou réinstalle (cf. [`hors_launcher`]).
    hors_launcher: Vec<(String, bool, String)>,
}

/// Résumé d'un [`ReleveLocal`] : quels jeux, installés ou non, et où. Deux relevés de
/// même empreinte donnent la même bibliothèque.
pub type Empreinte = Vec<(String, bool, String)>;

impl ReleveLocal {
    pub fn lire(config_dir: Option<&Path>) -> Self {
        let mut possedes = ubisoft::owned();
        let mut hors_launcher = Vec::new();
        if let Some(dir) = config_dir {
            possedes.extend(crate::accounts::owned_local(dir));
            hors_launcher = manual::scan(dir)
                .into_iter()
                .chain(detected::scan(dir))
                .map(|g| (g.id.clone(), hors_launcher::installe(&g), normalize(&g.launch_target)))
                .collect();
        }
        Self { installes: scan_installed(), possedes, hors_launcher }
    }

    pub fn empreinte(&self) -> Empreinte {
        let mut e: Empreinte = self
            .installes
            .iter()
            .chain(&self.possedes)
            .map(|g| (g.id.clone(), g.installed, g.install_dir.as_deref().map(normalize).unwrap_or_default()))
            .chain(self.hors_launcher.iter().cloned())
            .collect();
        e.sort();
        e
    }
}

/// Agrège les jeux de toutes les plateformes : d'abord les jeux **installés**
/// (fichiers locaux), puis les jeux **possédés** en ligne (comptes) et manuels.
pub fn scan_all(config_dir: Option<&Path>) -> Vec<GameDto> {
    let en_ligne = config_dir.map(crate::accounts::owned_online).unwrap_or_default();
    assembler(ReleveLocal::lire(config_dir), &en_ligne, config_dir)
}

/// Compose la bibliothèque à partir d'un relevé local et des possédés **déjà**
/// rapportés par les comptes en ligne (Steam, GOG, Epic).
///
/// 🔑 Aucun appel réseau ici. C'est ce qui permet de la recomposer à chaque jeu installé
/// ou désinstallé en réutilisant le dernier relevé en ligne, au lieu de rejouer la
/// séquence des comptes — dont le refresh GOG qui fait tourner son jeton.
pub fn assembler(local: ReleveLocal, en_ligne: &[GameDto], config_dir: Option<&Path>) -> Vec<GameDto> {
    // 1. Jeux installés, indexés par id.
    let mut map: HashMap<String, GameDto> =
        local.installes.into_iter().map(|g| (g.id.clone(), g)).collect();

    // 2. Jeux possédés : complètent la liste sans écraser l'installé. Le cache Ubisoft
    //    donne en plus leur jaquette aux jeux Ubisoft installés, absente du registre.
    for owned in local.possedes.into_iter().chain(en_ligne.iter().cloned()) {
        merge_owned(&mut map, owned);
    }

    if let Some(dir) = config_dir {
        // 3. Jeux ajoutés manuellement. Comme les détectés plus bas, ils restent dans la
        //    bibliothèque quand leur exécutable disparaît : « Pas installé », comme un jeu de
        //    launcher désinstallé (cf. `hors_launcher::installe`).
        for game in manual::scan(dir) {
            map.insert(game.id.clone(), hors_launcher::montre(game));
        }
        // 4. Jeux détectés hors launcher (surveillant de process).
        //
        // 🔑 FILET : un jeu détecté dont l'exécutable vit dans le dossier d'un jeu de
        // launcher n'en a jamais été un. Il a été repéré pendant que la bibliothèque
        // était en retard d'un scan — typiquement un jeu acheté puis lancé depuis Steam
        // dans la foulée. Sans ce contrôle, on garde les DEUX : le vrai jeu Steam et son
        // sosie « Hors launcher ». On l'écarte et on l'efface, sinon il revient à chaque
        // scan ; et on ne l'ajoute PAS aux exécutables refusés, sous peine d'empêcher
        // une détection légitime si le jeu était un jour désinstallé du launcher.
        let racines: Vec<String> = map
            .values()
            .filter_map(|g| g.install_dir.as_deref())
            .filter(|d| !d.is_empty())
            .map(normalize)
            .collect();
        let mut sosies: Vec<String> = Vec::new();
        for game in detected::scan(dir) {
            if est_un_sosie(&game, &racines) {
                sosies.push(game.id.clone());
                continue;
            }
            map.insert(game.id.clone(), hors_launcher::montre(game));
        }
        if !sosies.is_empty() {
            detected::purger(dir, &sosies);
        }
    }

    let mut games: Vec<GameDto> = map.into_values().collect();
    games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));

    if let Some(dir) = config_dir {
        marquer_achats_xbox(&mut games, &id_set::XBOX_PURCHASED.load(dir));
    }

    // Marque les jeux masqués (exclusion) et favoris (le front s'appuie dessus pour ses filtres).
    if let Some(dir) = config_dir {
        // Les jeux Steam récents n'ont plus d'image à l'adresse déduite de l'appid.
        crate::metadata::steam_art::appliquer(&mut games, dir);

        let excluded = id_set::HIDDEN.load(dir);
        let favorites = id_set::FAVORITES.load(dir);
        if !excluded.is_empty() || !favorites.is_empty() {
            for game in &mut games {
                game.hidden = excluded.contains(&game.id);
                game.favorite = favorites.contains(&game.id);
            }
        }

        // Dernière session « maison » (clic sur Jouer dans Torii) : comble les jeux sans
        // date du launcher (Riot/EA/Battle.net…) et l'emporte si plus récente que celle du launcher.
        let history = playhistory::load(dir);
        if !history.is_empty() {
            for game in &mut games {
                if let Some(&ours) = history.get(&game.id) {
                    game.last_played = Some(game.last_played.map_or(ours, |cur| cur.max(ours)));
                }
            }
        }
    }
    games
}

/// Un jeu Xbox n'est possédé que si l'utilisateur l'a dit.
fn marquer_achats_xbox(games: &mut [GameDto], achetes: &std::collections::HashSet<String>) {
    for game in games.iter_mut().filter(|g| g.platform == "xbox") {
        game.owned = achetes.contains(&game.id);
    }
}

/// Un jeu « détecté » est-il en réalité le sosie d'un jeu de launcher déjà présent ?
///
/// Isolée et testée parce que c'est la seule règle de l'application qui **supprime** une
/// entrée de la bibliothèque : trop stricte, elle laisse le doublon ; trop large, elle
/// efface un vrai jeu hors launcher rangé à côté de ses voisins.
///
/// On compare le dossier d'installation quand il existe, l'exécutable sinon — un jeu
/// détecté n'a pas toujours de dossier renseigné.
fn est_un_sosie(detecte: &GameDto, racines: &[String]) -> bool {
    let cible = detecte
        .install_dir
        .as_deref()
        .filter(|d| !d.is_empty())
        .unwrap_or(&detecte.launch_target);
    let cible = normalize(cible);
    racines.iter().any(|r| sous(&cible, r))
}

/// Fusionne un jeu possédé : s'il est déjà installé, on le marque « possédé »,
/// on récupère le temps de jeu et les visuels (le scan local Epic/GOG ne fournit
/// pas de jaquette — seul le compte en ligne l'a) ; sinon on l'ajoute (non installé).
fn merge_owned(map: &mut HashMap<String, GameDto>, mut owned: GameDto) {
    match map.get_mut(&owned.id) {
        Some(existing) => {
            // Un jeu Xbox du compte a été joué, pas forcément acheté (cf. `accounts::xbox`).
            if existing.platform != "xbox" {
                existing.owned = true;
            }
            if existing.playtime_minutes.is_none() {
                existing.playtime_minutes = owned.playtime_minutes;
            }
            if existing.last_played.is_none() {
                existing.last_played = owned.last_played;
            }
            // Visuels : un jeu installé (scan local) n'a souvent pas de jaquette ;
            // on récupère celle du compte en ligne. On n'écrase jamais l'existant.
            if existing.cover_url.is_none() {
                existing.cover_url = owned.cover_url.take();
            }
            if existing.hero_url.is_none() {
                existing.hero_url = owned.hero_url.take();
            }
            // Titre : le nouveau launcher Epic ne note pas le nom de ses jeux, le scan local
            // n'a alors que le nom du dossier. Celui du compte le remplace — sauf si le
            // compte n'a lui-même que l'identifiant technique (catalogue injoignable).
            if existing.provisional_title && !owned.title.is_empty() && owned.title != owned.launch_target {
                existing.title = std::mem::take(&mut owned.title);
                existing.provisional_title = false;
            }
        }
        None => {
            map.insert(owned.id.clone(), owned);
        }
    }
}

/// Lance un jeu selon sa plateforme et sa cible. `args` ne sert qu'aux jeux lancés par
/// leur propre fichier (hors launcher) : les launchers reçoivent une adresse, pas une
/// ligne de commande.
pub fn launch(platform: &str, target: &str, args: Option<&str>) -> Result<(), String> {
    match platform {
        "steam" => open_uri(&format!("steam://rungameid/{target}")),
        // Epic : toujours via le launcher (deeplink). Le lancement direct de l'exe casse
        // les jeux à SDK Epic Online Services (UNCHARTED…) et rien ne permet de les repérer.
        "epic" => launch_epic(target),
        // GOG : un jeu installé a un chemin d'exécutable ; un jeu possédé non
        // installé n'a que son id produit (numérique) → on ouvre GOG Galaxy dessus.
        "gog" if target.chars().all(|c| c.is_ascii_digit()) => {
            open_uri(&format!("goggalaxy://openGameView/{target}"))
        }
        // Ubisoft Connect : URI de lancement (ouvre le launcher sur le jeu).
        "ubisoft" => open_uri(&format!("uplay://launch/{target}/0")),
        // EA (app EA / ex-Origin) : lance (ou installe) via l'app EA.
        "ea" => open_uri(&format!("origin2://game/launch?offerIds={target}&autoDownload=1")),
        // Battle.net : voir `launch_battlenet` (le deeplink seul est ignoré si le client tourne).
        "battlenet" => launch_battlenet(target),
        // Riot : on lance via RiotClientServices.exe --launch-product=<id>.
        "riot" => {
            let client = riot::client_path().ok_or(crate::locale::tr("Riot Client introuvable.", "Riot Client not found."))?;
            Command::new(&client)
                .args(["--launch-product", target, "--launch-patchline", "live"])
                .spawn()
                .map(|_| ())
                .map_err(|e| if crate::locale::en() { format!("Couldn't launch the Riot game: {e}") } else { format!("Impossible de lancer le jeu Riot : {e}") })
        }
        // Microsoft Store / Game Pass : comme le menu Démarrer. Lancer l'exécutable du
        // paquet directement échoue souvent (le jeu attend l'identité de son paquet).
        "xbox" if target.contains('!') => open_uri(&xbox::adresse_de_lancement(target)),
        // Pas installé : on ne connaît que sa page.
        "xbox" => open_uri(&xbox::adresse_de_page(target)),
        // GOG installé et jeux manuels : on lance directement l'exécutable.
        _ => launch_executable(target, args.map(str::trim).filter(|a| !a.is_empty())),
    }
}

/// Déclenche l'**installation** d'un jeu possédé mais non installé : on ouvre le launcher
/// concerné sur son flux d'installation (deeplink de protocole). L'installation elle-même
/// se fait dans l'UI du launcher (comme Playnite) — Torii ne télécharge rien lui-même.
/// `config_dir` sert à résoudre le triplet d'installation Epic.
pub fn install(platform: &str, target: &str, config_dir: &Path) -> Result<(), String> {
    match platform {
        // Steam ouvre sa boîte de dialogue d'installation.
        "steam" => open_uri(&format!("steam://install/{target}")),
        // Epic : `action=install`. ⚠️ exige l'identifiant canonique COMPLET
        // (`namespace:catalogItemId:artifactId`) — avec le seul AppName, Epic s'ouvre mais
        // ne cible aucun jeu. On le résout (manifeste ou cache du compte), repli AppName seul.
        // On passe par le même chemin que le lancement (gère le job object de `tauri dev`).
        "epic" => {
            let id = epic::install_id(target, config_dir);
            epic_deeplink(&format!("com.epicgames.launcher://apps/{id}?action=install"))
        }
        // GOG Galaxy : pas de deeplink d'installation direct → on ouvre la fiche du jeu,
        // d'où l'utilisateur lance l'installation.
        "gog" => open_uri(&format!("goggalaxy://openGameView/{target}")),
        // Ubisoft Connect : URI d'installation.
        "ubisoft" => open_uri(&format!("uplay://install/{target}")),
        // App EA (ex-Origin) : on ne détecte pas l'état d'installation EA → on réutilise le
        // deeplink de lancement avec `autoDownload=1`, qui LANCE si déjà installé et TÉLÉCHARGE
        // sinon (robuste dans les deux cas, contrairement à un `download` qui ne lancerait pas).
        "ea" => open_uri(&format!("origin2://game/launch?offerIds={target}&autoDownload=1")),
        // Battle.net : même chemin que le lancement (ouvre le client sur le jeu, propose
        // l'install s'il n'est pas installé) — fiable que le client soit ouvert ou non.
        "battlenet" => launch_battlenet(target),
        // Xbox : l'installation se fait depuis la page du jeu.
        "xbox" => open_uri(&xbox::adresse_de_page(target)),
        // Riot / manuel : pas d'installation à distance (jeux déjà installés / ajoutés à la main).
        _ => Err(if crate::locale::en() { format!("Installing isn't supported for {platform}.") } else { format!("Installation non prise en charge pour {platform}.") }),
    }
}

/// Déclenche la **désinstallation** d'un jeu installé. On délègue systématiquement à l'UI
/// native du launcher (qui affiche sa propre confirmation et supprime les fichiers) plutôt
/// que de toucher au disque nous-mêmes — c'est l'approche de Playnite, et rien n'est jamais
/// supprimé sans que l'utilisateur valide dans la fenêtre du launcher.
pub fn uninstall(platform: &str, target: &str, install_dir: Option<&str>) -> Result<(), String> {
    match platform {
        // Steam ouvre sa propre boîte de dialogue de désinstallation.
        "steam" => open_uri(&format!("steam://uninstall/{target}")),
        // Epic Games Launcher : action `uninstall` sur l'app (confirmation dans le launcher).
        // ⚠️ Contrairement à `launch`, l'uninstall exige l'identifiant canonique COMPLET
        // (`namespace:catalogItemId:artifactId`) : avec le simple AppName, Epic s'ouvre mais
        // ne cible aucun jeu. On résout le triplet depuis le manifeste ou le journal du
        // nouveau launcher (repli AppName seul).
        "epic" => {
            let app_id = epic::full_app_id(target).unwrap_or_else(|| target.to_string());
            open_uri(&format!("com.epicgames.launcher://apps/{app_id}?action=uninstall"))
        }
        // Ubisoft Connect : URI de désinstallation (ouvre le launcher sur la confirmation).
        "ubisoft" => open_uri(&format!("uplay://uninstall/{target}")),
        // App EA (ex-Origin) : désinstallation via l'app EA.
        "ea" => open_uri(&format!("origin2://game/uninstall?offerIds={target}")),
        // GOG Galaxy n'expose pas de deeplink de désinstallation : on lance l'uninstaller
        // Inno Setup (`unins000.exe`) présent dans le dossier d'installation (il confirme).
        "gog" => {
            let dir = install_dir.ok_or(crate::locale::tr("Dossier d'installation GOG inconnu.", "Unknown GOG install folder."))?;
            let uninstaller = Path::new(dir).join("unins000.exe");
            if uninstaller.exists() {
                Command::new(&uninstaller)
                    .current_dir(dir)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| if crate::locale::en() { format!("Couldn't start the GOG uninstaller: {e}") } else { format!("Impossible de lancer la désinstallation GOG : {e}") })
            } else {
                // Repli : ouvre le dossier pour une désinstallation manuelle.
                tauri_plugin_opener::open_path(dir, None::<&str>)
                    .map_err(|e| if crate::locale::en() { format!("GOG uninstaller not found ({e})") } else { format!("Désinstallateur GOG introuvable ({e})") })
            }
        }
        // Battle.net n'expose aucune commande CLI de désinstallation par jeu, mais l'option
        // « Désinstaller » vit sous la roue crantée de la page du jeu dans le client. On ouvre
        // donc le client Battle.net sur cette page (deeplink `battlenet://<code>/`) plutôt que
        // l'explorateur de fichiers — cohérent avec les autres launchers qui délèguent leur UI.
        // ⚠️ Comme pour le lancement, le deeplink ouvre bien la page quand le client est fermé ;
        // si le client tourne déjà, Windows lance un 2e process que l'instance en cours ignore.
        "battlenet" => open_uri(&format!("battlenet://{target}/")),
        // Microsoft Store / Game Pass : la page du jeu dans l'appli Xbox, qui propose
        // « Désinstaller » (repli : les applications installées de Windows).
        "xbox" => open_uri(&xbox::adresse_de_gestion(target)),
        // Riot : pas de mécanisme de désinstallation par jeu — on ouvre le dossier
        // d'installation pour laisser l'utilisateur passer par l'outil du launcher.
        _ => match install_dir {
            Some(dir) => tauri_plugin_opener::open_path(dir, None::<&str>)
                .map_err(|e| if crate::locale::en() { format!("Couldn't open the game folder: {e}") } else { format!("Impossible d'ouvrir le dossier du jeu : {e}") }),
            None => Err(if crate::locale::en() { format!("Uninstalling isn't supported for {platform}.") } else { format!("Désinstallation non prise en charge pour {platform}.") }),
        },
    }
}

/// Lance un jeu Epic via le deeplink `com.epicgames.launcher://` (jeux en ligne à
/// anti-cheat/EOS qui exigent le launcher, ou jeux possédés non installés).
///
/// Subtilité : en `tauri dev`, l'app tourne dans un **job object** créé par cargo (pour la
/// tuer au Ctrl+C) qui interdit le breakaway. Tout process lancé directement par l'app y est
/// piégé et le bootstrapper de l'Epic Games Launcher meurt aussitôt. On tente donc d'abord un
/// spawn **détaché** (qui marche pour l'app installée, hors job), et en cas d'échec on demande
/// au **service WMI** — extérieur à notre job — de créer le process, qui survit alors.
fn launch_epic(app_name: &str) -> Result<(), String> {
    epic_deeplink(&format!(
        "com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"
    ))
}

/// Lance (ou ouvre l'install de) un jeu Battle.net. 🔑 Le deeplink `battlenet://<code>/` seul
/// est **ignoré par un client Battle.net déjà lancé** (rien ne se passe ; il ne marche que si
/// le client est fermé). On invoque donc l'exécutable directement avec `--exec="launch <code>"`
/// — la voie fiable dans les deux cas (lance le jeu s'il est installé, propose l'install sinon).
/// Repli sur le deeplink si l'exe est introuvable.
fn launch_battlenet(code: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;

    if let Some(exe) = crate::accounts::battlenet::launcher_exe() {
        let spawned = Command::new(&exe)
            .arg(format!("--exec=launch {code}"))
            .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok();
        if spawned {
            return Ok(());
        }
    }
    // Repli : le deeplink (fonctionne au moins quand le client est fermé).
    open_uri(&format!("battlenet://{code}/"))
}

/// Ouvre un deeplink `com.epicgames.launcher://` (launch **ou** install) en gérant le
/// confinement `tauri dev` (job object) comme [`launch_epic`] : spawn détaché, puis repli
/// `ShellExecuteW` en release / WMI en debug.
fn epic_deeplink(uri: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    let uri = uri.to_string();
    let Some(exe) = epic::launcher_exe() else {
        return open_uri(&uri); // repli : handler de protocole (app hors job)
    };
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;

    // Chemin rapide (app installée, hors job) : spawn détaché direct.
    let direct = Command::new(&exe)
        .arg(&uri)
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    if direct.is_ok() {
        return Ok(());
    }

    // Repli en cas d'échec du spawn direct.
    // - En RELEASE (app installée) il n'existe aucun job object → il suffit d'ouvrir le
    //   deeplink via `ShellExecuteW` (comme un clic sur un lien). On évite ainsi tout appel
    //   PowerShell/WMI, dont la seule présence dans le binaire est un motif « malware »
    //   flaggé par Windows Defender (création de process via WMI).
    // - En DEV (`tauri dev`), l'app tourne dans un job object qui interdit le breakaway : le
    //   seul moyen de faire survivre le bootstrapper Epic est de créer le process HORS du job,
    //   via le service WMI. Ce chemin n'est donc compilé qu'en debug.
    #[cfg(not(debug_assertions))]
    {
        return open_uri(&uri);
    }
    #[cfg(debug_assertions)]
    {
        return launch_via_wmi(&exe, &uri);
    }
}

/// Crée un process via `Win32_Process.Create` du **service WMI** : le process obtenu n'est
/// PAS dans notre job object, il survit donc au confinement de `tauri dev`. Utilisé en repli
/// quand le spawn direct est refusé (breakaway interdit).
///
/// ⚠️ Compilé **uniquement en debug** : en release, l'appel PowerShell/WMI est absent du binaire
/// (motif heuristique « malware » pour Windows Defender), et il n'y sert à rien (pas de job object).
#[cfg(debug_assertions)]
fn launch_via_wmi(exe: &Path, uri: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // exe et uri ne contiennent pas d'apostrophe → sûrs dans une chaîne PowerShell simple.
    let command_line = format!("\"{}\" \"{}\"", exe.display(), uri);
    let script = format!(
        "Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{{CommandLine='{command_line}'}} | Out-Null"
    );
    Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| if crate::locale::en() { format!("Couldn't launch Epic through WMI: {e}") } else { format!("Lancement Epic via WMI impossible : {e}") })
}

/// Ouvre une URI de protocole enregistré (steam://, com.epicgames.launcher://…) via
/// `ShellExecuteW` — exactement comme un clic sur un lien.
///
/// Pourquoi pas `cmd /C start` ni `Command::spawn` directement :
/// - `cmd /C start` casse sur le `&` du deeplink Epic (`…launch&silent=true`), traité
///   comme un séparateur de commandes.
/// - un `spawn` direct depuis notre app GUI (sans console) transmet des handles standard
///   invalides au processus enfant ; le bootstrapper de l'Epic Games Launcher meurt alors
///   aussitôt sans rien lancer. `ShellExecuteW` n'hérite pas des handles et détache le
///   processus proprement.
fn open_uri(uri: &str) -> Result<(), String> {
    shell_open(uri, None)
}

/// `ShellExecuteW` sur un fichier ou une adresse, avec d'éventuels paramètres (les
/// arguments qu'un jeu hors launcher ajoute à un raccourci ou à une adresse).
fn shell_open(uri: &str, parametres: Option<&str>) -> Result<(), String> {
    shell_open_dans(uri, parametres, None)
}

/// Comme [`shell_open`], en fixant le dossier de travail du programme lancé.
fn shell_open_dans(uri: &str, parametres: Option<&str>, dossier: Option<&Path>) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    // shell32!ShellExecuteW — renvoie une valeur > 32 en cas de succès.
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut core::ffi::c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    let to_wide = |s: &str| -> Vec<u16> { OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect() };
    let verb = to_wide("open");
    let file = to_wide(uri);
    // Gardé en vie jusqu'après l'appel : `ShellExecuteW` n'en reçoit qu'un pointeur.
    let params = parametres.map(to_wide);
    let dossier = dossier.map(|d| -> Vec<u16> { d.as_os_str().encode_wide().chain(std::iter::once(0)).collect() });

    // SW_SHOWNORMAL = 1.
    let code = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            params.as_ref().map_or(std::ptr::null(), |p| p.as_ptr()),
            dossier.as_ref().map_or(std::ptr::null(), |d| d.as_ptr()),
            1,
        )
    };
    if code > 32 {
        Ok(())
    } else {
        Err(if crate::locale::en() { format!("Couldn't open {uri} (ShellExecuteW code {code})") } else { format!("Impossible d'ouvrir {uri} (ShellExecuteW code {code})") })
    }
}

/// Lance une cible locale depuis son propre dossier. Le **répertoire de travail** est
/// toujours celui du fichier : beaucoup de jeux (et de scripts de lancement) référencent
/// leurs binaires en chemin relatif — ex. le `U4Launch.bat` d'UNCHARTED fait `start u4.exe`
/// et `.\Prerequisites\…`, donc sans le bon CWD Windows renvoie « u4.exe introuvable ».
///
/// - `.exe` : spawn direct.
/// - `.bat`/`.cmd` : via `cmd /c` (CreateProcess ne sait pas exécuter un script batch).
/// - autre (`.lnk`, `.url`…) : ShellExecute (le raccourci porte sa propre cible + dossier).
///
/// 🔑 `args` est ajouté **tel quel** à la ligne de commande (`raw_arg`), sans guillemets ni
/// échappement de notre part : c'est ce que fait un raccourci Windows, et c'est ce que
/// l'utilisateur a sous les yeux en saisissant `--exec="E:\Roms\jeu.iso"`. Le redécouper
/// nous-mêmes reviendrait à deviner les règles de chaque programme.
fn launch_executable(exe: &str, args: Option<&str>) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let path = Path::new(exe);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    let dir = path.parent();

    let mut cmd = match ext.as_deref() {
        Some("exe") => Command::new(path),
        Some("bat") | Some("cmd") => {
            // On passe le nom de fichier (pas le chemin complet) et on fixe le CWD au dossier
            // du script → évite les pièges de guillemets de `cmd /c` et donne le bon CWD.
            // CREATE_NO_WINDOW : pas de fenêtre console qui clignote au lancement.
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let name = path.file_name().unwrap_or(path.as_os_str());
            let mut c = Command::new("cmd");
            c.arg("/c").arg(name).creation_flags(CREATE_NO_WINDOW);
            c
        }
        _ => {
            return match args {
                Some(a) => shell_open(exe, Some(a)),
                None => tauri_plugin_opener::open_path(exe, None::<&str>)
                    .map_err(|e| if crate::locale::en() { format!("Couldn't launch {exe}: {e}") } else { format!("Impossible de lancer {exe} : {e}") }),
            };
        }
    };
    if let Some(a) = args {
        cmd.raw_arg(a);
    }
    if let Some(dir) = dir {
        cmd.current_dir(dir);
    }
    /// `ERROR_ELEVATION_REQUIRED` : l'exécutable exige les droits d'administrateur.
    const ELEVATION_REQUISE: i32 = 740;
    match cmd.spawn() {
        Ok(_) => Ok(()),
        // `CreateProcess` ne sait pas demander l'élévation ; `ShellExecuteW` si, et c'est
        // lui qui affiche l'invite de Windows. Sans ce repli, un jeu qui se lançait par
        // son raccourci échouait une fois ajouté par son exécutable.
        Err(e) if e.raw_os_error() == Some(ELEVATION_REQUISE) && ext.as_deref() == Some("exe") => {
            shell_open_dans(exe, args, dir)
        }
        Err(e) => Err(if crate::locale::en() { format!("Couldn't launch {exe}: {e}") } else { format!("Impossible de lancer {exe} : {e}") }),
    }
}

/// Taille totale d'un dossier (métadonnées uniquement, récursif).
/// Mémoire de [`taille_dossier`], vidée par [`oublier_tailles`].
static TAILLES: Mutex<Option<HashMap<String, u64>>> = Mutex::new(None);

/// Taille d'un dossier de jeu, gardée en mémoire jusqu'au prochain relevé en ligne.
///
/// 🔑 Additionner un dossier, c'est en parcourir chaque fichier : mesuré à ~0,5 s pour six
/// jeux GOG, Riot et Ubisoft, soit presque tout le coût de [`scan_installed`]. Supportable
/// pour un scan de temps en temps, pas pour la veille qui relit les jeux installés toutes
/// les 10 s. Chaque relevé en ligne (démarrage, F5, retour sur la fenêtre…) oublie ces
/// tailles : celle d'un jeu mis à jour finit donc par suivre.
pub(crate) fn taille_dossier(path: &Path) -> u64 {
    let cle = normalize(&path.to_string_lossy());
    if let Some(octets) = TAILLES.lock().ok().and_then(|t| t.as_ref()?.get(&cle).copied()) {
        return octets;
    }
    let octets = dir_size(path);
    if let Ok(mut t) = TAILLES.lock() {
        t.get_or_insert_with(HashMap::new).insert(cle, octets);
    }
    octets
}

/// Oublie les tailles mémorisées par [`taille_dossier`] : le prochain relevé les remesure.
pub(crate) fn oublier_tailles() {
    if let Ok(mut t) = TAILLES.lock() {
        *t = None;
    }
}

pub(crate) fn dir_size(path: &Path) -> u64 {
    let mut total = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            match entry.metadata() {
                Ok(md) if md.is_dir() => total += dir_size(&entry.path()),
                Ok(md) => total += md.len(),
                Err(_) => {}
            }
        }
    }
    total
}

/// Extrait, ligne par ligne, la valeur associée à une clé dans un texte VDF/ACF.
/// Les lignes ont la forme `"clé"\t\t"valeur"`.
pub(crate) fn vdf_first(text: &str, key: &str) -> Option<String> {
    vdf_all(text, key).into_iter().next()
}

/// Extrait toutes les valeurs associées à une clé (ex: tous les "path").
pub(crate) fn vdf_all(text: &str, key: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in text.lines() {
        let tokens: Vec<&str> = line.split('"').collect();
        // tokens: [avant, clé, entre, valeur, …]
        if tokens.len() >= 4 && tokens[1].eq_ignore_ascii_case(key) {
            out.push(tokens[3].to_string());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detecte(install_dir: Option<&str>, exe: &str) -> GameDto {
        GameDto {
            id: "detected:truc".into(),
            title: "Truc".into(),
            platform: "detected".into(),
            launch_target: exe.into(),
            install_dir: install_dir.map(str::to_string),
            ..Default::default()
        }
    }

    fn racines() -> Vec<String> {
        [
            r"C:\Program Files (x86)\Steam\steamapps\common\Portal 2",
            r"D:\GOG Games\Cyberpunk 2077",
        ]
        .iter()
        .map(|r| normalize(r))
        .collect()
    }

    /// Les options de lancement d'un jeu hors launcher arrivent au programme **telles
    /// qu'elles sont écrites**, guillemets et espaces compris — comme depuis un raccourci.
    #[test]
    fn les_options_de_lancement_arrivent_telles_quelles() {
        let dir = std::env::temp_dir().join(format!("torii lancement {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let sortie = dir.join("lancé avec.txt");
        let cmd = std::env::var("ComSpec").unwrap_or_else(|_| r"C:\Windows\System32\cmd.exe".into());

        launch("manual", &cmd, Some(&format!(r#"  /c echo --exec="E:\Roms\jeu.iso" -windowed> "{}"  "#, sortie.display()))).unwrap();

        // Le programme est lancé sans être attendu : on lui laisse le temps d'écrire.
        let mut lu = String::new();
        for _ in 0..50 {
            lu = std::fs::read_to_string(&sortie).unwrap_or_default();
            if !lu.trim().is_empty() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert_eq!(lu.trim(), r#"--exec="E:\Roms\jeu.iso" -windowed"#);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Le cas qui motive tout : un jeu acheté puis lance depuis son launcher avant que
    /// Torii ait rescanne. Il ne doit PAS rester dans la bibliotheque a cote du vrai.
    #[test]
    fn un_jeu_de_launcher_repere_trop_tot_est_un_sosie() {
        let g = detecte(
            Some(r"C:\Program Files (x86)\Steam\steamapps\common\Portal 2"),
            r"C:\Program Files (x86)\Steam\steamapps\common\Portal 2\portal2.exe",
        );
        assert!(est_un_sosie(&g, &racines()));
    }

    /// Sans dossier d'installation, c'est l'executable qui tranche.
    #[test]
    fn l_executable_suffit_quand_le_dossier_manque() {
        let g = detecte(
            None,
            r"D:\GOG Games\Cyberpunk 2077\bin\x64\Cyberpunk2077.exe",
        );
        assert!(est_un_sosie(&g, &racines()));
    }

    /// Un vrai jeu hors launcher ne doit jamais etre efface, meme range juste a cote.
    #[test]
    fn un_vrai_hors_launcher_est_preserve() {
        let g = detecte(Some(r"E:\Jeux\Genshin Impact"), r"E:\Jeux\Genshin Impact\game.exe");
        assert!(!est_un_sosie(&g, &racines()));
        // Aucune racine connue : rien ne peut etre un sosie.
        assert!(!est_un_sosie(&g, &[]));
    }

    /// Le piege du prefixe : « Portal 2 Demo » n'est pas dans « Portal 2 ». Sans le `\`
    /// de `sous`, ce jeu-la serait efface de la bibliotheque.
    #[test]
    fn un_dossier_voisin_au_nom_plus_long_n_est_pas_un_sosie() {
        let g = detecte(
            Some(r"C:\Program Files (x86)\Steam\steamapps\common\Portal 2 Demo"),
            r"C:\Program Files (x86)\Steam\steamapps\common\Portal 2 Demo\demo.exe",
        );
        assert!(!est_un_sosie(&g, &racines()));
    }

    /// La comparaison ignore la casse et le sens des separateurs : Windows les melange
    /// (registre, manifestes, `GetProcessImageFileName`) et le sosie passerait au travers.
    #[test]
    fn la_comparaison_survit_a_la_casse_et_aux_slashs() {
        let g = detecte(None, "c:/PROGRAM FILES (X86)/steam/SteamApps/Common/Portal 2/portal2.exe");
        assert!(est_un_sosie(&g, &racines()));
    }

    #[test]
    fn un_jeu_xbox_n_est_possede_que_s_il_est_marque_achete() {
        let jeu = |id: &str, platform: &str, owned: bool| GameDto { id: id.into(), platform: platform.into(), owned, ..Default::default() };
        let mut jeux = [jeu("xbox:a", "xbox", false), jeu("xbox:b", "xbox", true), jeu("steam:1", "steam", true)];
        marquer_achats_xbox(&mut jeux, &std::collections::HashSet::from(["xbox:a".to_string()]));
        assert_eq!(jeux.each_ref().map(|g| g.owned), [true, false, true]);
        assert_eq!(jeux.each_ref().map(GameDto::acces_xbox), [false, true, false]);
    }

    /// Le même jeu Xbox, installé et déjà joué sur le compte : une seule entrée, qui garde son
    /// lancement et gagne jaquette et temps de jeu, sans passer pour acheté.
    #[test]
    fn un_jeu_xbox_installe_et_joue_ne_fait_qu_un() {
        let id = xbox::id("Editeur.Jeu_abc");
        let installe = GameDto {
            id: id.clone(),
            platform: "xbox".into(),
            installed: true,
            launch_target: "Editeur.Jeu_abc!Game".into(),
            ..Default::default()
        };
        let du_compte = GameDto {
            id: xbox::id("editeur.jeu_abc"),
            platform: "xbox".into(),
            cover_url: Some("https://i/poster".into()),
            playtime_minutes: Some(90),
            launch_target: "9NB".into(),
            ..Default::default()
        };
        let mut map = HashMap::from([(id.clone(), installe)]);
        merge_owned(&mut map, du_compte);
        assert_eq!(map.len(), 1);
        let jeu = &map[&id];
        assert!(jeu.installed && !jeu.owned);
        assert_eq!(jeu.launch_target, "Editeur.Jeu_abc!Game");
        assert_eq!(jeu.playtime_minutes, Some(90));
        assert_eq!(jeu.cover_url.as_deref(), Some("https://i/poster"));
    }

    /// Un jeu du nouveau launcher Epic n'a que le nom de son dossier : le compte lui
    /// rend son vrai titre. Un titre lu dans un manifeste, lui, n'est jamais touché.
    #[test]
    fn le_compte_remplace_un_titre_provisoire_et_lui_seul() {
        let installe = |title: &str, provisional_title: bool| GameDto {
            id: "epic:Calluna".into(),
            title: title.into(),
            provisional_title,
            platform: "epic".into(),
            launch_target: "Calluna".into(),
            ..Default::default()
        };
        let possede = |title: &str| GameDto {
            id: "epic:Calluna".into(),
            title: title.into(),
            platform: "epic".into(),
            owned: true,
            launch_target: "Calluna".into(),
            ..Default::default()
        };
        let titre_apres = |installe: GameDto, possede: GameDto| {
            let mut map = HashMap::from([(installe.id.clone(), installe)]);
            merge_owned(&mut map, possede);
            map["epic:Calluna"].title.clone()
        };

        assert_eq!(titre_apres(installe("Control_dossier", true), possede("Control")), "Control");
        assert_eq!(titre_apres(installe("Control (manifeste)", false), possede("Control")), "Control (manifeste)");
        // Catalogue injoignable : le compte n'a que l'AppName, le dossier reste plus parlant.
        assert_eq!(titre_apres(installe("Control_dossier", true), possede("Calluna")), "Control_dossier");
    }
}
