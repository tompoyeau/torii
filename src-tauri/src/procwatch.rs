//! Détection des jeux qui tournent — **y compris lancés hors de Torii**.
//!
//! Sert à dater « Récemment joué » avec précision : jusqu'ici seule une partie lancée
//! depuis Torii était datée (au clic sur « Jouer »), donc une session démarrée depuis
//! Steam, le bureau ou un raccourci n'apparaissait jamais.
//!
//! # Pourquoi pas `sysinfo`
//!
//! Mesuré sur une machine réelle (370 process) : un rafraîchissement complet `sysinfo`
//! avec les chemins coûte **~11,9 ms**, et l'ancien suivi de session le faisait toutes
//! les 3 secondes *pendant la partie* — exactement au moment où il ne faut rien coûter.
//!
//! Ici un tick, c'est : un `EnumProcesses` (un appel système qui rend un simple tableau
//! de PID) puis la résolution du chemin des seuls PID **apparus depuis le tick précédent**
//! — en régime de croisière, zéro ou un. Mesuré à **0,42 ms par tick**, soit 28× moins
//! que l'approche précédente, et moins de 0,01 % d'un cœur au rythme retenu.

use crate::journal;
use crate::models::GameDto;
use crate::platforms::{detected, normalize, playhistory, sous as under};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

/// Rythme au repos : un jeu qui démarre doit apparaître vite dans « Récemment joué ».
const POLL_IDLE: Duration = Duration::from_secs(5);
/// Rythme pendant une partie : on n'attend plus qu'une fermeture, autant se faire oublier.
const POLL_IN_GAME: Duration = Duration::from_secs(15);
/// Au-delà, un « Jouer » cliqué dans Torii dont aucun process n'est apparu est abandonné
/// (jeu qui ne démarre pas, exécutable hors du dossier connu…).
const ARM_TIMEOUT: Duration = Duration::from_secs(120);
/// Durée pendant laquelle un process inconnu est réexaminé à chaque passage. Windows
/// n'inscrit un jeu dans sa liste qu'au moment où il le remarque : à la toute première
/// partie, cette inscription arrive souvent APRÈS le démarrage du process. Sans ce
/// sursis, on ne jugerait ce process qu'une fois, trop tôt, et la partie serait perdue.
const SURSIS: Duration = Duration::from_secs(120);
/// Plafond de process en sursis : borne la mémoire et le travail par passage, même sur
/// une machine qui lance beaucoup de programmes.
const MAX_SURSIS: usize = 24;

/// Un process pas (encore) reconnu, gardé sous le coude le temps du sursis.
struct Candidat {
    exe: String,
    depuis: Instant,
}

/// Un jeu détectable : les chemins dont l'apparition d'un process signe une partie.
struct Target {
    id: String,
    /// Titre affichable, repris tel quel dans la présence publiée aux amis.
    title: String,
    /// Jeu tout juste découvert dont le titre n'est encore qu'une devinette : on le
    /// tient hors de la présence le temps qu'IGDB tranche. Sans ça, les amis voient
    /// « Rainbow Six » puis « Tom Clancy's Rainbow Six Siege » quelques secondes après,
    /// ce qui leur compte deux lancements et fait surgir deux bandeaux.
    provisoire: bool,
    /// Dossier d'installation et/ou exécutable, normalisés (comparaison façon Windows).
    roots: Vec<String>,
    /// Famille du paquet Windows d'un jeu du Store ou du Game Pass : ses process portent
    /// cette identité quel que soit le chemin sous lequel Windows les montre (la racine du
    /// paquet est une suite de liens vers le dossier choisi dans l'appli Xbox).
    paquet: Option<String>,
}

/// Une partie en cours : les process qui la composent et l'instant où elle a commencé.
#[derive(Default)]
struct Running {
    pids: HashSet<u32>,
    /// Démarrage réel du premier process (`GetProcessTimes`), pas l'instant de détection.
    since: i64,
}

#[derive(Default)]
pub struct WatchState {
    targets: Vec<Target>,
    /// Jeux en cours, par id.
    running: HashMap<String, Running>,
    /// Jeu lancé DEPUIS Torii avec l'option « revenir à la fermeture » : à sa fermeture,
    /// on restaure la fenêtre et le front rouvre sa fiche.
    armed: Option<(String, Instant)>,
}

/// État partagé du surveillant (géré par Tauri).
#[derive(Default)]
pub struct Watch(pub Mutex<WatchState>);

/// Émis quand un jeu est détecté en cours d'exécution (lancé d'où que ce soit).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GameLaunched {
    id: String,
    at: i64,
}

/// Émis quand un jeu suivi se ferme (→ le front rouvre sa fiche).
#[derive(Clone, Serialize)]
struct GameExited {
    id: String,
}

/// Reconstruit la liste des jeux à surveiller à partir d'un scan de bibliothèque.
/// Appelé après chaque `scan_library` : un jeu installé entre-temps devient détectable.
pub fn set_targets(app: &tauri::AppHandle, games: &[GameDto]) {
    let targets = targets_from(games);
    if let Ok(mut state) = app.state::<Watch>().0.lock() {
        state.targets = targets;
    }
}

/// Traduit une bibliothèque en cibles détectables.
fn targets_from(games: &[GameDto]) -> Vec<Target> {
    games
        .iter()
        .filter_map(|g| {
            let mut roots: Vec<String> = Vec::new();
            if let Some(dir) = g.install_dir.as_deref().filter(|d| !d.is_empty()) {
                roots.push(normalize(dir));
            }
            // Jeu manuel sans dossier renseigné : l'exécutable lui-même fait la cible.
            if roots.is_empty() && g.launch_target.to_lowercase().ends_with(".exe") {
                roots.push(normalize(&g.launch_target));
            }
            let paquet = (g.platform == "xbox")
                .then(|| crate::platforms::xbox::famille_de_cible(&g.launch_target).to_string())
                .filter(|f| !f.is_empty());
            (!roots.is_empty() || paquet.is_some()).then(|| Target {
                id: g.id.clone(),
                title: g.title.clone(),
                roots,
                provisoire: false,
                paquet,
            })
        })
        .collect()
}

/// Id du jeu auquel appartient un exécutable, s'il y en a un.
fn match_id(targets: &[Target], exe: &str) -> Option<String> {
    let path = normalize(exe);
    targets
        .iter()
        .find(|t| t.roots.iter().any(|r| under(&path, r)))
        .map(|t| t.id.clone())
}

/// Id du jeu du Store dont le process porte l'identité de paquet. Ne demande rien à
/// Windows tant qu'aucun jeu du Store n'est surveillé.
fn match_paquet(targets: &[Target], pid: u32) -> Option<String> {
    if !targets.iter().any(|t| t.paquet.is_some()) {
        return None;
    }
    let famille = package_family(pid)?;
    targets
        .iter()
        .find(|t| t.paquet.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&famille)))
        .map(|t| t.id.clone())
}

/// Ce qu'a donné l'adoption d'un exécutable inconnu de la bibliothèque.
enum Adoption {
    /// La cible existait déjà : deuxième exécutable d'un jeu déjà découvert, lancé hors
    /// de son dossier. Rien à enregistrer.
    Connue(String),
    /// Vrai jeu hors launcher : à inscrire dans `detected_games.json`.
    HorsLauncher(String, GameDto),
    /// Jeu de **launcher**, installé depuis le dernier scan de bibliothèque. À afficher
    /// tout de suite, mais surtout **jamais** à inscrire comme détecté.
    Rattrape(String, GameDto),
}

/// Un exécutable inconnu appartient-il à un jeu de launcher installé depuis le dernier
/// scan de bibliothèque ?
///
/// 🔑 C'est le contrôle qui évite le doublon le plus visible de Torii : on achète un jeu,
/// on le lance depuis Steam dans la foulée, et comme la bibliothèque date d'avant l'achat
/// le surveillant ne le reconnaît pas — il le classe « hors launcher ». Le scan suivant
/// ajoute alors le vrai jeu Steam **à côté** de son sosie.
///
/// Le relevé est **purement local** (manifestes, registre) : aucun appel réseau, donc rien
/// qui puisse peser au moment précis où une partie démarre. Et il ne tourne que pour un
/// exécutable que Windows classe comme jeu et que la bibliothèque ignore — autant dire
/// une fois par jeu nouvellement installé.
fn jeu_de_launcher_frais(exe: &str) -> Option<GameDto> {
    let path = normalize(exe);
    crate::platforms::scan_installed().into_iter().find(|g| {
        g.install_dir
            .as_deref()
            .filter(|d| !d.is_empty())
            .is_some_and(|d| under(&path, &normalize(d)))
    })
}

/// Adopte un exécutable inconnu de la bibliothèque si Windows le classe comme jeu
/// (cf. [`crate::platforms::detected`]) : il devient une cible surveillée sur-le-champ.
fn adopt(
    state: &mut WatchState,
    config_dir: Option<&std::path::Path>,
    exe: &str,
) -> Option<Adoption> {
    let dir = config_dir?;
    let game = detected::identify(exe)?;
    if detected::is_ignored(dir, exe) {
        return None;
    }
    if let Some(target) = state.targets.iter().find(|t| t.id == game.id) {
        return Some(Adoption::Connue(target.id.clone()));
    }

    // Avant de le déclarer hors launcher : et si la bibliothèque était juste en retard ?
    // On l'adopte alors sous sa VRAIE identité (id et titre du launcher), ce qui a deux
    // effets : la présence annonce le bon jeu, et la cible étant posée, on ne repassera
    // plus par ce relevé au prochain passage de la boucle.
    if let Some(vrai) = jeu_de_launcher_frais(exe) {
        state.targets.push(Target {
            id: vrai.id.clone(),
            title: vrai.title.clone(),
            roots: vec![normalize(
                vrai.install_dir.as_deref().unwrap_or(&vrai.launch_target),
            )],
            provisoire: false, // le launcher donne le vrai titre : rien à faire trancher par IGDB
            paquet: None,
        });
        return Some(Adoption::Rattrape(vrai.id.clone(), vrai));
    }

    state.targets.push(Target {
        id: game.id.clone(),
        title: game.title.clone(),
        roots: vec![normalize(
            game.install_dir.as_deref().unwrap_or(&game.launch_target),
        )],
        provisoire: true,
        paquet: None,
    });
    Some(Adoption::HorsLauncher(game.id.clone(), game))
}

/// Demande à IGDB le vrai nom du jeu découvert (et sa jaquette), puis corrige l'entrée
/// enregistrée, la présence en cours et l'affichage. Tourne sur son propre fil : la
/// requête réseau n'a rien à faire dans la boucle de surveillance.
fn resolve_title(app: &tauri::AppHandle, config_dir: std::path::PathBuf, game: GameDto) {
    let exe = detected::executable(&game.launch_target);
    let reconnu = crate::metadata::igdb::recognize(&game.title, exe.as_deref());
    // Reconnu ou non, ce titre suit les règles actuelles : le rattrapage n'a pas à le revoir.
    detected::marquer_verifies(&config_dir, std::slice::from_ref(&game.id));
    // 🔑 Quoi qu'il arrive ensuite — titre reconnu, introuvable, ou panne réseau — la
    // cible cesse d'être provisoire : sinon une recherche infructueuse suffirait à
    // retenir la présence de ce jeu pour toute la session.
    let Some((name, meta)) = reconnu else {
        liberer(app, &game.id, None);
        return;
    };
    let Some(updated) = detected::refine(&config_dir, &game.id, |g| {
        g.title = name.clone();
        g.cover_url = g.cover_url.take().or_else(|| meta.cover_url.clone());
        g.hero_url = g.hero_url.take().or_else(|| meta.hero_url.clone());
        g.genre = g.genre.take().or_else(|| meta.genre.clone());
        g.description = g.description.take().or_else(|| meta.description.clone());
        g.developer = g.developer.take().or_else(|| meta.developer.clone());
        g.year = g.year.or(meta.year.map(|y| y as i32));
        if g.screenshots.is_empty() {
            g.screenshots = meta.screenshots.clone();
        }
    }) else {
        liberer(app, &game.id, None);
        return;
    };

    // La partie en cours n'a pas encore été diffusée (cible provisoire) : on lui donne
    // son vrai nom avant de la libérer, pour que les amis ne voient que celui-là.
    liberer(app, &updated.id, Some(&updated.title));
    journal::write(
        &config_dir,
        "INFO",
        &format!("jeu détecté reconnu par IGDB : « {} » → « {} »", game.title, updated.title),
    );
    let _ = app.emit("game-detected", updated);
}

/// Revoit, une fois, le titre des jeux détectés nommés par une version antérieure de la
/// reconnaissance (cf. [`detected::a_reverifier`]). Tourne sur son propre fil au démarrage.
///
/// Un appel à IGDB par jeu dont le titre n'est plus le titre deviné, une seule fois : le
/// jeu est ensuite retenu comme vérifié. Une panne laisse le jeu à revoir au prochain
/// lancement ; la limite du proxy arrête la passe.
pub fn reverifier_noms(app: &tauri::AppHandle) {
    use crate::metadata::igdb::{self, Reverification};
    let Ok(config_dir) = app.path().app_config_dir() else { return };
    let mut faits: Vec<String> = Vec::new();
    for game in detected::a_reverifier(&config_dir) {
        let devine = detected::titre_devine(&game);
        let exe = detected::executable(&game.launch_target);
        let (titre, meta) = match igdb::reverifier(&devine, exe.as_deref(), &game.title) {
            Reverification::Garder => {
                faits.push(game.id);
                continue;
            }
            Reverification::Renommer(nom, meta) => (nom, Some(meta)),
            Reverification::Rendre => (devine, None),
            Reverification::Panne => continue,
            Reverification::Limite => break,
        };
        faits.push(game.id.clone());
        let Some(updated) = detected::refine(&config_dir, &game.id, |g| {
            g.title = titre.clone();
            remplacer_fiche(g, meta.as_ref());
        }) else {
            continue;
        };
        // La fiche mémorisée sous cet id est celle du mauvais jeu : on la redemandera.
        crate::metadata::oublier(&config_dir, &game.id);
        igdb::oublier(&config_dir, &game.id);
        liberer(app, &updated.id, Some(&updated.title));
        journal::write(
            &config_dir,
            "INFO",
            &format!("jeu détecté renommé : « {} » → « {} »", game.title, updated.title),
        );
        let _ = app.emit("game-detected", updated);
    }
    detected::marquer_verifies(&config_dir, &faits);
}

/// Remplace ce que la reconnaissance avait posé sur un jeu détecté par la fiche `meta`
/// (ou rien).
///
/// ⚠️ Contrairement à [`resolve_title`], qui ne comble que les vides, ici on ÉCRASE : ces
/// champs viennent tous du mauvais jeu. Sauf une jaquette ou une bannière qui ne vient pas
/// d'IGDB — choisie sur le disque, elle est à l'utilisateur.
fn remplacer_fiche(g: &mut GameDto, meta: Option<&crate::metadata::igdb::IgdbMeta>) {
    let d_igdb = |url: &Option<String>| {
        url.as_deref().is_none_or(crate::metadata::igdb::image_igdb)
    };
    if d_igdb(&g.cover_url) {
        g.cover_url = meta.and_then(|m| m.cover_url.clone());
    }
    if d_igdb(&g.hero_url) {
        g.hero_url = meta.and_then(|m| m.hero_url.clone());
    }
    g.genre = meta.and_then(|m| m.genre.clone());
    g.description = meta.and_then(|m| m.description.clone());
    g.developer = meta.and_then(|m| m.developer.clone());
    g.year = meta.and_then(|m| m.year).map(|y| y as i32);
    g.screenshots = meta.map(|m| m.screenshots.clone()).unwrap_or_default();
}

/// Lève la réserve posée sur un jeu fraîchement découvert : sa présence peut circuler,
/// éventuellement sous le nom qu'IGDB a rendu.
fn liberer(app: &tauri::AppHandle, id: &str, titre: Option<&str>) {
    if let Ok(mut state) = app.state::<Watch>().0.lock() {
        if let Some(cible) = state.targets.iter_mut().find(|t| t.id == id) {
            if let Some(titre) = titre {
                cible.title = titre.to_string();
            }
            cible.provisoire = false;
        }
    }
}

/// Toutes les parties en cours, de la plus récente (celle devant laquelle la personne est) à
/// la plus ancienne : `(id, titre, depuis)`. Un jeu au titre encore provisoire est laissé de
/// côté : on ne montre rien plutôt qu'un nom qui va changer. Le tri de ce qui se montre
/// (jeux muets, logiciels) est fait par `partie_a_montrer`.
pub fn running_games(app: &tauri::AppHandle) -> Vec<(String, String, i64)> {
    let state = app.state::<Watch>();
    let Ok(state) = state.0.lock() else {
        return Vec::new();
    };
    let mut parties: Vec<(String, String, i64)> = state
        .running
        .iter()
        .filter_map(|(id, r)| {
            let cible = state.targets.iter().find(|t| &t.id == id);
            if cible.is_some_and(|t| t.provisoire) {
                return None;
            }
            Some((id.clone(), cible.map(|t| t.title.clone()).unwrap_or_default(), r.since))
        })
        .collect();
    parties.sort_by(|a, b| b.2.cmp(&a.2));
    parties
}

/// La partie à montrer — à soi dans la bande du haut, aux amis dans la présence :
/// `(id, titre, depuis)`, la plus récente parmi celles qui tournent, ou `None`.
///
/// 🔑 UNE SEULE RÈGLE POUR LES DEUX, sinon on se verrait « en ligne » pendant que les amis
/// nous voient « en jeu ». Sont écartés :
/// - les jeux réduits au silence (Paramètres → Réseau Torii, `PRESENCE_MUTED`) ;
/// - les logiciels rangés parmi les jeux Steam, comme Wallpaper Engine qui tourne en
///   permanence : il affichait « en jeu depuis 11 h » (`categories::est_logiciel`).
///
/// Un jeu écarté laisse la place au suivant : un vrai jeu lancé pendant que Wallpaper Engine
/// tourne est bien celui qu'on montre.
pub fn partie_a_montrer(app: &tauri::AppHandle) -> Option<(String, String, i64)> {
    let dir = app.path().app_config_dir().ok()?;
    let muets = crate::platforms::id_set::PRESENCE_MUTED.load(&dir);
    running_games(app).into_iter().find(|(id, _, _)| {
        !muets.contains(id)
            && !crate::metadata::categories::appid(id, None)
                .is_some_and(|a| crate::metadata::categories::est_logiciel(&dir, a))
    })
}

/// Secondes écoulées depuis la dernière action clavier/souris de l'utilisateur.
/// Sert à passer en « absent » plutôt que d'afficher « en ligne » devant un PC désert.
pub fn idle_seconds() -> u64 {
    sys::idle_seconds()
}

/// Diagnostic : quels jeux de `games` tournent en ce moment. Même rapprochement que la
/// surveillance continue, mais en une passe — sert à vérifier la détection sur une
/// machine réelle (`cargo run --example watch`).
pub fn running_now(games: &[GameDto]) -> Vec<(String, Option<i64>)> {
    let targets = targets_from(games);
    let mut found: Vec<(String, Option<i64>)> = pids()
        .into_iter()
        .filter_map(|p| Some((match_id(&targets, &exe_path(p)?)?, started_at(p))))
        .collect();
    found.sort();
    found.dedup_by(|a, b| a.0 == b.0);
    found
}

/// Arme le retour automatique : le jeu vient d'être lancé depuis Torii, on rouvrira sa
/// fiche à sa fermeture. La détection du process, elle, est commune à tous les jeux.
pub fn arm(app: &tauri::AppHandle, game_id: String) {
    if let Ok(mut state) = app.state::<Watch>().0.lock() {
        state.armed = Some((game_id, Instant::now()));
    }
}

/// Démarre le fil de surveillance (un seul pour toute l'application).
pub fn spawn(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut seen: HashSet<u32> = HashSet::new();
        let mut candidats: HashMap<u32, Candidat> = HashMap::new();
        loop {
            let delay = tick(&app, &mut seen, &mut candidats);
            std::thread::sleep(delay);
        }
    });
}

/// Un passage : repère les process apparus et disparus, en déduit les parties.
/// Renvoie le délai avant le prochain passage.
fn tick(
    app: &tauri::AppHandle,
    seen: &mut HashSet<u32>,
    candidats: &mut HashMap<u32, Candidat>,
) -> Duration {
    let config_dir = app.path().app_config_dir().ok();
    let state_handle = app.state::<Watch>();
    let Ok(mut state) = state_handle.0.lock() else {
        return POLL_IDLE;
    };

    // Rien à surveiller (bibliothèque pas encore scannée) : aucun appel système.
    if state.targets.is_empty() {
        return POLL_IDLE;
    }

    let alive: HashSet<u32> = pids().into_iter().collect();

    // 1) Process à examiner : ceux qui viennent d'apparaître (dont il faut résoudre le
    //    chemin), plus les inconnus encore en sursis, dont on a déjà le chemin.
    let mut launched: Vec<(String, Option<i64>)> = Vec::new();
    let mut discovered: Vec<GameDto> = Vec::new();
    // Jeux de launcher installes depuis le dernier scan : a afficher, jamais a inscrire
    // comme detectes.
    let mut rattrapes: Vec<GameDto> = Vec::new();
    candidats.retain(|pid, c| alive.contains(pid) && c.depuis.elapsed() < SURSIS);
    let mut examiner: Vec<(u32, String)> = candidats
        .iter()
        .map(|(pid, c)| (*pid, c.exe.clone()))
        .collect();
    for pid in alive.difference(seen) {
        if let Some(exe) = exe_path(*pid) {
            examiner.push((*pid, exe));
        }
    }

    for (pid, exe) in examiner {
        let id = match match_id(&state.targets, &exe).or_else(|| match_paquet(&state.targets, pid)) {
            Some(id) => {
                candidats.remove(&pid);
                id
            }
            // Inconnu de la bibliothèque : Windows sait peut-être, lui, que c'est un
            // jeu (cf. `platforms::detected`). Si oui, il rejoint les cibles séance
            // tenante — la présence et « Récemment joué » suivent sans attendre un scan.
            None => match adopt(&mut state, config_dir.as_deref(), &exe) {
                Some(adoption) => {
                    candidats.remove(&pid);
                    match adoption {
                        Adoption::Connue(id) => id,
                        Adoption::HorsLauncher(id, game) => {
                            discovered.push(game);
                            id
                        }
                        Adoption::Rattrape(id, game) => {
                            rattrapes.push(game);
                            id
                        }
                    }
                }
                // Pas (encore) reconnu : on le garde en sursis s'il a le profil d'un
                // jeu, pour le rejuger quand Windows aura peut-être tranché.
                None => {
                    if detected::peut_etre_un_jeu(&exe) {
                        // Plafond atteint : on fait de la place en évinçant le plus
                        // ancien, jamais en refusant le nouveau venu — c'est lui qui
                        // vient de démarrer, donc le plus susceptible d'être la partie.
                        if candidats.len() >= MAX_SURSIS && !candidats.contains_key(&pid) {
                            if let Some(vieux) = candidats
                                .iter()
                                .min_by_key(|(_, c)| c.depuis)
                                .map(|(pid, _)| *pid)
                            {
                                candidats.remove(&vieux);
                            }
                        }
                        candidats.entry(pid).or_insert_with(|| Candidat {
                            exe,
                            depuis: Instant::now(),
                        });
                    }
                    continue;
                }
            },
        };
        let first = !state.running.contains_key(&id);
        let started = started_at(pid).unwrap_or_else(|| now_unix());
        let entry = state.running.entry(id.clone()).or_default();
        entry.pids.insert(pid);
        if first {
            entry.since = started;
            // Date = démarrage RÉEL du process, pas l'instant où on le remarque. Ça
            // couvre les 5 s de latence du sondage, et surtout le cas d'un jeu (ou d'une
            // application permanente type Wallpaper Engine) déjà lancé quand Torii
            // s'ouvre : il est daté de son vrai démarrage, pas de « maintenant ».
            launched.push((id, Some(started)));
        }
    }

    // 2) Process disparus → un jeu dont plus aucun process ne tourne s'est fermé.
    let mut exited: Vec<String> = Vec::new();
    state.running.retain(|id, running| {
        running.pids.retain(|p| alive.contains(p));
        if running.pids.is_empty() {
            exited.push(id.clone());
            false
        } else {
            true
        }
    });

    *seen = alive;

    // Le « Jouer » cliqué dans Torii dont rien n'est jamais apparu : on désarme.
    if let Some((id, since)) = &state.armed {
        if since.elapsed() > ARM_TIMEOUT && !state.running.contains_key(id) {
            state.armed = None;
        }
    }
    let armed_id = state.armed.as_ref().map(|(id, _)| id.clone());
    let in_game = !state.running.is_empty();
    drop(state); // aucun verrou tenu pendant les écritures disque et les émissions

    // Jeux découverts à l'instant : on les inscrit sur le disque (ils feront partie de
    // la bibliothèque au prochain scan), on prévient le front, et on demande à IGDB de
    // corriger le titre deviné — en arrière-plan, pour ne pas retarder la surveillance.
    for game in discovered {
        if let Some(dir) = config_dir.clone() {
            if !crate::platforms::detected::remember(&dir, &game) {
                continue;
            }
            journal::write(
                &dir,
                "INFO",
                &format!("jeu détecté hors launcher : « {} » ({})", game.title, game.launch_target),
            );
            let _ = app.emit("game-detected", game.clone());
            let app = app.clone();
            std::thread::spawn(move || resolve_title(&app, dir, game));
        }
    }

    // Jeux de launcher installés depuis le dernier scan. On les pousse au front pour
    // qu'ils apparaissent tout de suite, sous leur vraie identité — mais **rien n'est
    // écrit** dans `detected_games.json`, et on ne demande pas son avis à IGDB : le
    // launcher connaît déjà le titre. Le prochain scan de bibliothèque les trouvera par
    // la voie normale ; d'ici là, la carte est déjà là.
    //
    // L'événement est celui des jeux détectés parce que le front n'y fait rien de
    // spécifique — il insère ou rafraîchit une carte à partir de l'id (`noteDetected`).
    for game in rattrapes {
        if let Some(dir) = config_dir.clone() {
            journal::write(
                &dir,
                "INFO",
                &format!(
                    "jeu de launcher repéré avant son scan : « {} » ({}) — pas de doublon hors launcher",
                    game.title, game.platform
                ),
            );
        }
        let _ = app.emit("game-detected", game);
    }

    for (id, started) in launched {
        let at = match app.path().app_config_dir() {
            Ok(dir) => {
                // Un jeu hors launcher qu'on avait dit désinstallé : on y joue, il est donc là.
                if crate::platforms::hors_launcher::remis_en_service(&dir, &id) {
                    crate::libwatch::hors_launcher_modifie(app);
                }
                match started {
                    Some(ts) => playhistory::record_at(&dir, &id, ts).unwrap_or_default(),
                    None => playhistory::record(&dir, &id).unwrap_or_default(),
                }
            }
            Err(_) => 0,
        };
        let _ = app.emit("game-launched", GameLaunched { id, at });
    }

    for id in exited {
        // Seul un jeu lancé depuis Torii (option « revenir à la fermeture ») ramène la
        // fenêtre au premier plan : sinon Torii surgirait à la fin de n'importe quelle
        // partie lancée ailleurs.
        if armed_id.as_deref() != Some(id.as_str()) {
            continue;
        }
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            let _ = win.maximize();
        }
        let _ = app.emit("game-exited", GameExited { id });
        if let Ok(mut state) = state_handle.0.lock() {
            state.armed = None;
        }
    }

    if in_game {
        POLL_IN_GAME
    } else {
        POLL_IDLE
    }
}

/// Instant Unix courant, repli quand `GetProcessTimes` ne répond pas.
fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// Les aides de comparaison de chemin vivent dans `platforms` (`normalize` / `sous`,
// importée ici sous le nom `under`) : le filet de `scan_all` doit comparer exactement
// comme la détection, sinon il ne rattrape pas ce qu'elle laisse passer.

// --- Énumération des process (Win32) --------------------------------------------

#[cfg(windows)]
mod sys {
    use std::ffi::c_void;

    type Handle = *mut c_void;
    /// Droit minimal permettant de lire le chemin d'un process — n'exige aucune élévation.
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    /// `FILETIME` : compteur 64 bits scindé en deux mots de 32 bits.
    #[repr(C)]
    #[derive(Default)]
    pub struct FileTime {
        low: u32,
        high: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn K32EnumProcesses(pids: *mut u32, cb: u32, needed: *mut u32) -> i32;
        fn GetProcessTimes(
            h: Handle,
            creation: *mut FileTime,
            exit: *mut FileTime,
            kernel: *mut FileTime,
            user: *mut FileTime,
        ) -> i32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
        fn QueryFullProcessImageNameW(h: Handle, flags: u32, buf: *mut u16, size: *mut u32) -> i32;
        fn CloseHandle(h: Handle) -> i32;
    }

    /// PID actifs. UN appel système, aucune donnée annexe : c'est ce qui rend le tick
    /// quasi gratuit comparé à un inventaire complet des process.
    pub fn pids() -> Vec<u32> {
        let mut buf = vec![0u32; 4096];
        let mut needed = 0u32;
        let ok = unsafe { K32EnumProcesses(buf.as_mut_ptr(), (buf.len() * 4) as u32, &mut needed) };
        if ok == 0 {
            return Vec::new();
        }
        buf.truncate(needed as usize / std::mem::size_of::<u32>());
        buf
    }

    /// `LASTINPUTINFO` : taille de la structure + tick du dernier événement d'entrée.
    #[repr(C)]
    struct LastInputInfo {
        cb_size: u32,
        time: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(info: *mut LastInputInfo) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }

    /// Secondes depuis la dernière frappe ou le dernier mouvement de souris.
    /// Un seul appel système, aucun hook clavier : rien qui ressemble à un enregistreur
    /// de frappe, et rien qui coûte quoi que ce soit.
    pub fn idle_seconds() -> u64 {
        unsafe {
            let mut info = LastInputInfo {
                cb_size: std::mem::size_of::<LastInputInfo>() as u32,
                time: 0,
            };
            if GetLastInputInfo(&mut info) == 0 {
                return 0;
            }
            // Les deux compteurs bouclent tous les 49 jours : la soustraction en `u32`
            // reste juste au passage du tour, contrairement à un calcul en `u64`.
            u64::from(GetTickCount().wrapping_sub(info.time)) / 1000
        }
    }

    /// Instant Unix (secondes) auquel le process a démarré. Rend « Récemment joué »
    /// exact à la seconde plutôt qu'au rythme du sondage.
    pub fn started_at(pid: u32) -> Option<i64> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut creation = FileTime::default();
            let (mut exit, mut kernel, mut user) =
                (FileTime::default(), FileTime::default(), FileTime::default());
            let ok = GetProcessTimes(h, &mut creation, &mut exit, &mut kernel, &mut user);
            CloseHandle(h);
            if ok == 0 {
                return None;
            }
            // FILETIME = intervalles de 100 ns depuis le 1er janvier 1601 ; l'écart avec
            // l'époque Unix est de 11 644 473 600 secondes.
            let ticks = ((creation.high as u64) << 32) | creation.low as u64;
            Some((ticks / 10_000_000) as i64 - 11_644_473_600)
        }
    }

    /// Chemin de l'exécutable d'un PID. `None` si le process a déjà disparu ou s'il est
    /// protégé (process système) — deux cas normaux, sans intérêt ici.
    pub fn exe_path(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 512];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut size);
            CloseHandle(h);
            (ok != 0).then(|| String::from_utf16_lossy(&buf[..size as usize]))
        }
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetPackageFamilyName(h: Handle, len: *mut u32, buf: *mut u16) -> i32;
    }

    /// Famille du paquet Windows d'un process (`Éditeur.Jeu_idéditeur`), `None` pour un
    /// programme classique : la très grande majorité, qui répond aussitôt
    /// `APPMODEL_ERROR_NO_PACKAGE`. Même droit minimal que pour lire le chemin.
    pub fn package_family(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            // PACKAGE_FAMILY_NAME_MAX_LENGTH (64 + 1 + 13) + le zéro final.
            let mut buf = [0u16; 80];
            let mut len = buf.len() as u32;
            let code = GetPackageFamilyName(h, &mut len, buf.as_mut_ptr());
            CloseHandle(h);
            if code != 0 || len == 0 {
                return None;
            }
            // `len` compte le zéro final.
            let fin = buf[..len as usize].iter().position(|&c| c == 0).unwrap_or(len as usize);
            Some(String::from_utf16_lossy(&buf[..fin])).filter(|f| !f.is_empty())
        }
    }
}

#[cfg(not(windows))]
mod sys {
    pub fn pids() -> Vec<u32> {
        Vec::new()
    }
    pub fn exe_path(_pid: u32) -> Option<String> {
        None
    }
    pub fn package_family(_pid: u32) -> Option<String> {
        None
    }
    pub fn started_at(_pid: u32) -> Option<i64> {
        None
    }
    pub fn idle_seconds() -> u64 {
        0
    }
}

use sys::{exe_path, package_family, pids, started_at};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_is_windows_friendly() {
        assert_eq!(normalize(r"C:\Jeux\Mon Jeu\"), r"c:\jeux\mon jeu");
        assert_eq!(normalize("C:/Jeux/Mon Jeu"), r"c:\jeux\mon jeu");
    }

    /// Le rapprochement accepte un exe en sous-dossier du jeu, mais doit refuser un
    /// dossier voisin dont le nom commence pareil.
    #[test]
    fn root_prefix_matching() {
        let root = normalize(r"C:\Steam\steamapps\common\Portal 2");
        let m = |p: &str| under(&normalize(p), &root);
        assert!(m(r"C:\Steam\steamapps\common\Portal 2\portal2.exe"));
        assert!(m(r"C:\Steam\steamapps\common\Portal 2\bin\win64\game.exe"));
        assert!(!m(r"C:\Steam\steamapps\common\Portal 2 Demo\portal2.exe"));
        assert!(!m(r"C:\Steam\steamapps\common\Autre Jeu\jeu.exe"));
    }
}
