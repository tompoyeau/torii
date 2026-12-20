import type { Abonnement, Friend, FriendsCommon, Game, GameDto, GameMeta, GameSheet, CatalogueGamePass, JeuCatalogue, JeuGamePass, TargetInspection, LibraryIndex, LibrarySnapshot, OwnedGameSheet, Settings, SocialPrefs, SteamAchievements, SteamProfile, StoreExtras, StoreGame, StoreHome, StoreItem, StoreGridItem, StoreBrowse, StoreBrowseSort, StoreShelfItem, StoreShelfKind, StoreSuggestion, StoreTag, Sortie, SyncResult, ToriiAccount, ToriiBlocked, ToriiCircle, ToriiDevice, ToriiPerson, ToriiSignIn, WishlistItem } from "../types";
import { avatarFictif } from "./covers";
import { MODE_WEB } from "./mode";
import { commandeConnue, commandeWeb } from "./web";
import { t } from "../i18n";

/** Champs saisis par l'utilisateur pour ajouter un jeu à la main. */
export interface ManualInput {
  title: string;
  launchTarget: string;
  /** Arguments passés à la cible (`-windowed`, la ROM d'un émulateur…). */
  launchArgs?: string | null;
  installDir?: string | null;
  coverUrl?: string | null;
  /**
   * Fiche choisie dans la recherche. Absente : le jeu garde ce qu'il a. Présente mais
   * vide : ce qu'une fiche précédente avait apporté est effacé.
   */
  fiche?: ManualSheet | null;
}

/** Ce qu'une fiche apporte à un jeu ajouté à la main, hors titre et jaquette. */
export interface ManualSheet {
  heroUrl?: string | null;
  genre?: string | null;
  description?: string | null;
  developer?: string | null;
  year?: number | null;
  screenshots?: string[];
}

/**
 * Pont vers la couche native Rust.
 *
 * Tout passe par `call` / `callOrThrow`, qui distinguent deux échecs longtemps
 * confondus dans un même `try/catch` :
 *   - **hors Tauri** (`npm run dev` dans un navigateur) : l'import du module échoue
 *     → repli silencieux, l'app reste utilisable sur des données fictives ;
 *   - **erreur du backend** (commande qui échoue vraiment) : journalisée en
 *     `console.error` au lieu d'être déguisée en « hors Tauri ».
 */

type Args = Record<string, unknown>;
type Invoke = typeof import("@tauri-apps/api/core").invoke;

let cachedInvoke: Invoke | undefined;

/**
 * 🔑 Le module `@tauri-apps/api` s'importe très bien dans un navigateur nu : ce qui
 * échoue, c'est `invoke`, qui lit `window.__TAURI_INTERNALS__.invoke`. Tester la
 * présence de ce global est donc le seul moyen fiable de distinguer « hors Tauri »
 * d'une commande qui a vraiment échoué.
 */
export function hasTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function loadInvoke(): Promise<Invoke | null> {
  if (cachedInvoke) return cachedInvoke; // mémorisé une fois le module chargé
  if (!hasTauriRuntime()) return null;
  try {
    ({ invoke: cachedInvoke } = await import("@tauri-apps/api/core"));
  } catch {
    return null;
  }
  return cachedInvoke ?? null;
}

/**
 * La démo du site : un navigateur nu, sans compte, sur des données inventées.
 *
 * 🔑 Ni l'application, ni la version web (`lib/mode.ts`). Tout ce qui retombe sur des données
 * fictives passe par ce test : la version web n'a pas de pont natif non plus, mais elle
 * montre de vraies données, et une panne ne doit jamais y afficher celles de la démo.
 */
export function modeDemo(): boolean {
  return !hasTauriRuntime() && !MODE_WEB;
}

/** `true` dans l'application Tauri, `false` dans un navigateur nu (preview). */
export async function inTauri(): Promise<boolean> {
  return (await loadInvoke()) !== null;
}

/** Appelle une commande Rust ; renvoie `fallback` si elle est indisponible ou échoue. */
async function call<T>(cmd: string, args: Args | undefined, fallback: T): Promise<T> {
  if (MODE_WEB) {
    if (!commandeConnue(cmd)) return fallback;
    try {
      return await commandeWeb<T>(cmd, args);
    } catch (err) {
      console.error(`[torii] échec de ${cmd}`, err);
      return fallback;
    }
  }
  const invoke = await loadInvoke();
  if (!invoke) {
    console.info(`[torii] ${cmd} indisponible hors Tauri`);
    return fallback;
  }
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    console.error(`[torii] échec de ${cmd}`, err);
    return fallback;
  }
}

/** Appelle une commande Rust en laissant remonter l'erreur (l'appelant la traite). */
async function callOrThrow<T>(cmd: string, args?: Args): Promise<T> {
  if (MODE_WEB) return await commandeWeb<T>(cmd, args);
  const invoke = await loadInvoke();
  if (!invoke) throw new Error(t("systeme.commandeHorsApplication", { commande: cmd }));
  return await invoke<T>(cmd, args);
}

// --- Langue et région ---------------------------------------------------------

/**
 * Informe la couche native de la langue et de la région choisies.
 *
 * 🔑 POURQUOI RUST A BESOIN DE LE SAVOIR. Ce n'est pas l'interface qui interroge les
 * boutiques, c'est Rust : `l=french` sur le Steam Store, `locale=fr-FR` chez GOG,
 * `country=FR` sur le comparateur de prix. Une langue qui ne vivrait que dans le
 * navigateur laisserait arriver des descriptions françaises dans une interface anglaise.
 *
 * ⚠️ Appelé au démarrage ET à chaque changement — la couche native n'a aucun moyen de
 * lire `localStorage`, qui appartient à la fenêtre.
 */
export async function setLocale(language: string, region: string, choice: ChoixLocale): Promise<void> {
  await call<void>("set_locale", { language, region, choice }, undefined);
}

/** Le réglage tel qu'il apparaît dans les Paramètres (`"system"` et `null` compris). */
export interface ChoixLocale {
  language: string | null;
  region: string | null;
}

/**
 * Le réglage retenu côté natif par la dernière session, `null` s'il n'y en a pas (première
 * ouverture, fichier écrit par la 0.21.0, hors Tauri). Voir `locale::choix_retenu`.
 */
export async function choixLocaleRetenu(): Promise<ChoixLocale | null> {
  return await call<ChoixLocale | null>("locale_choice", undefined, null);
}

/**
 * `"fr"` si Torii était déjà installé avant d'avoir des langues — l'utilisateur doit alors
 * rester en français. `null` pour une installation neuve, et hors Tauri.
 */
export async function langueHeritee(): Promise<"fr" | null> {
  return await call<"fr" | null>("langue_heritee", undefined, null);
}

/**
 * Relance l'application.
 *
 * Utilisé après un changement de langue : l'interface bascule tout de suite, mais les
 * descriptions des jeux déjà chargées en mémoire restent dans l'ancienne langue jusqu'au
 * prochain démarrage.
 *
 * ⚠️ Hors Tauri (démo en ligne), on recharge la page. Ne rien faire laissait un bouton
 * « Redémarrer maintenant » inerte — et c'est dans la démo qu'il sert le plus : sa
 * bibliothèque fictive est construite au chargement, un rechargement la reconstruit
 * dans la nouvelle langue.
 */
export async function relaunchApp(): Promise<void> {
  if (!hasTauriRuntime()) {
    window.location.reload();
    return;
  }
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

// --- Lancement / installation -------------------------------------------------

export async function launchGame(game: Game): Promise<void> {
  await launchSource(game.platform, game.launchTarget, game.launchArgs);
}

/**
 * Lance une provenance précise (plateforme + cible), pour les jeux multi-sources. `args` :
 * les arguments d'un jeu hors launcher, ignorés par les launchers.
 */
export async function launchSource(platform: string, target?: string, args?: string): Promise<void> {
  await call<void>("launch_game", { platform, target: target ?? "", args: args ?? null }, undefined);
}

/** Déclenche l'installation d'un jeu (ouvre le launcher sur son flux d'installation). */
export async function installGame(game: Game): Promise<void> {
  await installSource(game.platform, game.launchTarget);
}

/** Installe une provenance précise (plateforme + cible), pour les jeux multi-sources. */
export async function installSource(platform: string, target?: string): Promise<void> {
  await call<void>("install_game", { platform, target: target ?? "" }, undefined);
}

/**
 * Déclenche la désinstallation d'un jeu installé : délègue à l'UI native du launcher
 * (Steam/Epic/GOG/Ubisoft/EA), qui affiche sa propre confirmation. Pour les jeux fusionnés,
 * on cible la provenance installée. L'erreur remonte (l'appelant sort de l'état « en cours »).
 */
export async function uninstallGame(game: Game): Promise<void> {
  const src = game.sources?.find((s) => s.installed);
  const platform = src?.platform ?? game.platform;
  const target = src?.launchTarget ?? game.launchTarget ?? "";
  if (!(await inTauri())) return; // preview navigateur : rien à désinstaller
  await callOrThrow<void>("uninstall_game", {
    platform,
    target,
    installDir: game.installDir ?? null,
  });
}

/**
 * Enregistre « maintenant » comme dernière session du jeu (au clic sur Jouer).
 * Donne une date de dernière session aux jeux sans stats de launcher (Riot/EA/Battle.net…).
 * Renvoie l'horodatage Unix posé, ou null hors Tauri.
 */
export async function recordLaunch(id: string): Promise<number | null> {
  return await call<number | null>("record_launch", { id }, null);
}

/** Ouvre le dossier d'installation d'un jeu dans l'explorateur de fichiers. No-op hors Tauri. */
export async function openInstallDir(dir: string): Promise<void> {
  await call<void>("open_install_dir", { path: dir }, undefined);
}

/**
 * Arme le suivi d'une session de jeu : Torii se minimise, surveille le process du
 * jeu (sous `installDir`) et, à sa fermeture, revient au premier plan puis émet
 * l'événement `game-exited`. No-op hors Tauri.
 */
export async function startGameWatch(gameId: string, installDir: string): Promise<void> {
  await call<void>("start_game_watch", { gameId, installDir }, undefined);
}

/** La partie en cours sur ce PC (`since` en secondes Unix), ou `null`. */
export interface JeuEnCours {
  id: string;
  title: string;
  since: number;
}

/** Ce qui tourne en ce moment, vu par le surveillant de process. `null` hors Tauri. */
export async function jeuEnCours(): Promise<JeuEnCours | null> {
  return await call<JeuEnCours | null>("jeu_en_cours", undefined, null);
}

/** S'abonne à la fermeture d'un jeu suivi ; renvoie une fonction de désabonnement. */
export async function onGameLaunched(
  cb: (gameId: string, at: number) => void,
): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<{ id: string; at: number }>("game-launched", (e) =>
      cb(e.payload.id, e.payload.at),
    );
  } catch {
    return () => {};
  }
}

/**
 * S'abonne aux jeux **découverts hors launcher** par le surveillant de process.
 * Émis deux fois pour un même jeu : à la détection (titre deviné d'après le dossier),
 * puis quand IGDB a reconnu le vrai titre et fourni la jaquette.
 */
export async function onGameDetected(cb: (game: GameDto) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<GameDto>("game-detected", (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

/**
 * S'abonne aux bibliothèques recalculées par Torii lui-même (veille `libwatch`) : un jeu
 * installé, désinstallé, téléchargé ou acheté arrive sans resynchronisation.
 */
export async function onLibraryUpdated(cb: (games: GameDto[]) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<GameDto[]>("library-updated", (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

export async function onGameExited(cb: (gameId: string) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<{ id: string }>("game-exited", (e) => cb(e.payload.id));
  } catch {
    return () => {};
  }
}

// --- Comptes (connexion / déconnexion) ----------------------------------------
// Ces commandes ouvrent une fenêtre de login et bloquent jusqu'à la connexion (ou
// l'expiration) : leur erreur est affichée à l'utilisateur, donc on la laisse remonter.

export async function connectSteam(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_steam");
}
export async function disconnectSteam(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_steam");
}
export async function connectGog(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_gog");
}
export async function disconnectGog(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_gog");
}
export async function connectEpic(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_epic");
}
export async function disconnectEpic(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_epic");
}
export async function connectEa(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_ea");
}
export async function disconnectEa(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_ea");
}
export async function connectBattlenet(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_battlenet");
}
export async function disconnectBattlenet(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_battlenet");
}
export async function connectXbox(): Promise<Settings> {
  return await callOrThrow<Settings>("connect_xbox");
}
export async function disconnectXbox(): Promise<Settings> {
  return await callOrThrow<Settings>("disconnect_xbox");
}

/** Enregistre la clé API Steam (chemin avancé, chaîne vide = effacement). */
export async function setSteamKey(key: string): Promise<Settings | null> {
  return await call<Settings | null>("set_steam_key", { key }, null);
}

/** Renvoie l'état des connexions de comptes. */
export async function getSettings(): Promise<Settings | null> {
  return await call<Settings | null>("get_settings", undefined, null);
}

// --- Métadonnées ---------------------------------------------------------------

/** Métadonnée IGDB résolue pour un jeu (renvoyée par `enrich_igdb`). */
export interface MetaUpdate {
  id: string;
  genre?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  heroUrl?: string | null;
  developer?: string | null;
  year?: number | null;
  screenshots: string[];
  /** Catégories (tags Steam nommés). Vide = rien de neuf : garder celles qu'on a. */
  tags?: string[];
}

/**
 * Peuple la métadonnée descriptive de toute la bibliothèque via IGDB (source unique,
 * cross-plateforme : Fortnite, Valorant, WoW…) : genre, description, captures, jaquette
 * de repli, hero, studio, année. Cache disque côté Rust. Les résultats arrivent par lots
 * via l'événement `igdb-batch` (`onBatch` appelé au fil de l'eau pour un affichage
 * progressif) ; l'ensemble final est aussi renvoyé en filet de sécurité. No-op hors Tauri.
 */
export async function enrichIgdb(
  onBatch: (updates: MetaUpdate[]) => void,
): Promise<void> {
  let unlisten: (() => void) | null = null;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    unlisten = await listen<MetaUpdate[]>("igdb-batch", (e) => onBatch(e.payload));
  } catch {
    // Hors Tauri : pas d'événements.
  }
  try {
    const all = await call<MetaUpdate[]>("enrich_igdb", undefined, []);
    onBatch(all); // filet : réapplique le total (fusion idempotente).
  } finally {
    if (unlisten) unlisten();
  }
}

/**
 * Enrichit un seul jeu à la demande (ouverture du détail) : description,
 * captures, développeur, année, genre. Résultat mis en cache côté Rust.
 * Renvoie `null` hors Tauri.
 */
export async function enrichGame(game: Game): Promise<GameMeta | null> {
  return await call<GameMeta | null>(
    "enrich_game",
    {
      id: game.id,
      platform: game.platform,
      launchTarget: game.launchTarget ?? "",
      title: game.title,
      installed: game.installed,
    },
    null,
  );
}

/** Réponse de `refresh_game_info`. */
export interface GameRefresh {
  meta: GameMeta;
  igdb: MetaUpdate | null;
  coverUrl: string | null;
  heroUrl: string | null;
}

/** Oublie tout ce que les caches savent d'un jeu et le redemande (« Actualiser les infos »). */
export async function refreshGameInfo(game: Game): Promise<GameRefresh | null> {
  return await call<GameRefresh | null>(
    "refresh_game_info",
    {
      id: game.id,
      platform: game.platform,
      launchTarget: game.launchTarget ?? "",
      title: game.title,
      installed: game.installed,
    },
    null,
  );
}

// --- Service social (comptes, amis, présence) -----------------------------------
//
// Ces ponts NE masquent PAS les erreurs, contrairement au reste du fichier : le message
// du serveur (« Code incorrect. », « Aucun compte ne correspond à ce code. ») est écrit
// pour être montré tel quel à l'utilisateur. Les avaler laisserait un formulaire muet.

async function social<T>(cmd: string, args?: Args): Promise<T> {
  if (MODE_WEB) return await commandeWeb<T>(cmd, args);
  const invoke = await loadInvoke();
  if (!invoke) throw new Error(t("systeme.socialHorsApplication"));
  return await invoke<T>(cmd, args);
}

/**
 * Demande un code de connexion. Renvoie le code lui-même quand le serveur tourne en
 * mode développement — dans ce cas aucun e-mail ne part, et l'interface l'affiche.
 */
export async function toriiRequestCode(email: string, captcha?: string): Promise<string | null> {
  return (await social<string | null>("torii_request_code", captcha ? { email, captcha } : { email })) ?? null;
}

/** Vérifie le code et ouvre la session (persistée chiffrée côté Rust). */
export async function toriiVerify(email: string, code: string): Promise<ToriiSignIn> {
  return await social<ToriiSignIn>("torii_verify", { email, code });
}

/** Crée le compte avec le pseudo choisi. C'est ici, et nulle part ailleurs, qu'il naît. */
export async function toriiSignup(signupToken: string, displayName: string): Promise<ToriiAccount> {
  return await social<ToriiAccount>("torii_signup", { signupToken, displayName });
}

/** Supprime le compte Torii, définitivement. Rien n'est conservé côté serveur. */
export async function toriiDeleteAccount(): Promise<void> {
  await social<void>("torii_delete_account", {});
}

/** Compte connecté, ou `null` (session absente, révoquée, ou hors application). */
export async function toriiMe(): Promise<ToriiAccount | null> {
  return await call<ToriiAccount | null>("torii_me", undefined, null);
}

export async function toriiLogout(): Promise<void> {
  await social<void>("torii_logout");
}

export async function toriiSetProfile(patch: {
  displayName?: string;
  steamId?: string | null;
  steamDiscoverable?: boolean;
  shareLibrary?: boolean;
}): Promise<ToriiAccount> {
  return await social<ToriiAccount>("torii_set_profile", patch);
}

export async function toriiCircle(): Promise<ToriiCircle> {
  return await social<ToriiCircle>("torii_circle");
}

export async function toriiInvite(friendCode: string): Promise<void> {
  await social<void>("torii_invite", { friendCode });
}

/** Invite une personne trouvée par suggestion : on a son identifiant, pas son code. */
export async function toriiInviteAccount(accountId: string): Promise<void> {
  await social<void>("torii_invite_account", { accountId });
}

export async function toriiRespond(accountId: string, accept: boolean): Promise<void> {
  await social<void>("torii_respond", { accountId, accept });
}

export async function toriiRemoveFriend(accountId: string): Promise<void> {
  await social<void>("torii_remove_friend", { accountId });
}

/** Bloque un compte : plus d'amitié ni de demande entre les deux, et il ne peut plus inviter. */
export async function toriiBlock(accountId: string): Promise<void> {
  await social<void>("torii_block", { accountId });
}

/** Les comptes qu'on a bloqués, du plus récent au plus ancien. */
export async function toriiBlocked(): Promise<ToriiBlocked[]> {
  return await social<ToriiBlocked[]>("torii_blocked");
}

export async function toriiUnblock(accountId: string): Promise<void> {
  await social<void>("torii_unblock", { accountId });
}

/** Régénère son code d'ami ; l'ancien cesse aussitôt de fonctionner. */
export async function toriiRotateCode(): Promise<string> {
  return await social<string>("torii_rotate_code");
}

/** Les appareils connectés à ce compte Torii, du plus récemment vu au plus ancien. */
export async function toriiDevices(): Promise<ToriiDevice[]> {
  return await social<ToriiDevice[]>("torii_devices");
}

/** Déconnecte un appareil. Le serveur refuse ceux qui ne sont pas à nous. */
export async function toriiRevokeDevice(id: string): Promise<void> {
  await social<void>("torii_revoke_device", { id });
}

/** Déconnecte tous les autres appareils — jamais celui-ci. */
export async function toriiRevokeOtherDevices(): Promise<void> {
  await social<void>("torii_revoke_other_devices");
}

/** Amis Steam déjà sur Torii (les deux comptes doivent être découvrables). */
export async function toriiSuggestions(steamIds: string[]): Promise<ToriiPerson[]> {
  return await social<ToriiPerson[]>("torii_suggestions", { steamIds });
}

export async function toriiPrefs(): Promise<SocialPrefs> {
  return await call<SocialPrefs>("torii_prefs", undefined, {
    presenceMode: "offline",
    sharePresence: false,
    awayAfterMinutes: 10,
    notifyFriendLaunch: true,
    notifyFriendRequest: true,
    steamAutoLinked: false,
    syncLibrary: false,
  });
}

export async function toriiSetPrefs(prefs: SocialPrefs): Promise<SocialPrefs> {
  return await social<SocialPrefs>("torii_set_prefs", { prefs });
}

/** Jeux qu'on ne diffuse jamais (applications permanentes, jeux qu'on garde pour soi). */
export async function toriiMutedGames(): Promise<string[]> {
  return await call<string[]>("torii_muted_games", undefined, []);
}

export async function toriiMuteGame(id: string, muted: boolean): Promise<string[]> {
  return await social<string[]>("torii_mute_game", { id, muted });
}

// --- Bibliothèques synchronisées ------------------------------------------------

/**
 * Envoie la bibliothèque maintenant. `force` réenvoie même si rien n'a changé.
 *
 * ⚠️ Ne lève pas quand rien ne part : `skipped` dit pourquoi (`off` = synchronisation
 * éteinte, `deconnecte` = pas de compte Torii, `inchange` = déjà à jour). Seul un envoi
 * qui échoue vraiment remonte une erreur.
 */
export async function librarySync(force = false): Promise<SyncResult> {
  return await social<SyncResult>("library_sync", { force });
}

/** Index : mes appareils, et ceux des amis qui partagent. Ne télécharge aucun jeu. */
export async function libraryIndex(): Promise<LibraryIndex> {
  return await call<LibraryIndex>("library_index", undefined, { mine: [], friends: [] });
}

/** La bibliothèque d'un appareil (le mien, ou celui d'un ami qui partage). */
export async function libraryOf(accountId: string, deviceId: string): Promise<LibrarySnapshot> {
  return await social<LibrarySnapshot>("library_of", { accountId, deviceId });
}

/** Oublie un appareil côté serveur (sa bibliothèque est effacée). */
export async function libraryForgetDevice(deviceId: string): Promise<void> {
  await social<void>("library_forget_device", { deviceId });
}

/**
 * Active ou coupe la synchronisation. 🔑 La couper **efface** ce qui est déjà sur le
 * serveur : une bibliothèque qu'on a cessé de tenir à jour tromperait les amis.
 */
export async function librarySetSync(enabled: boolean): Promise<SyncResult> {
  return await social<SyncResult>("library_set_sync", { enabled });
}

/** Active l'envoi du temps de jeu, ou le coupe et l'efface du serveur. */
export async function librarySetPlaytime(enabled: boolean): Promise<void> {
  await social<void>("library_set_playtime", { enabled });
}

/**
 * Cercle poussé par le battement de cœur (toutes les 30 s) : publier sa présence
 * renvoie celle des amis, donc l'interface se met à jour sans rien demander.
 */
export async function onToriiCircle(cb: (circle: ToriiCircle) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<ToriiCircle>("torii-circle", (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

/** Clic sur un bandeau : Torii doit s'ouvrir à l'endroit indiqué (`amis` seulement). */
export async function onToriiOuvrir(cb: (action: string) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<string>("torii-ouvrir", (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

// --- Journal --------------------------------------------------------------------

/**
 * Note une erreur d'interface dans le journal de l'application. Silencieux hors Tauri,
 * et surtout : ne doit JAMAIS lever à son tour — on est déjà sur un chemin d'erreur.
 */
export async function logFrontError(message: string): Promise<void> {
  await call<void>("log_front_error", { message: message.slice(0, 4000) }, undefined);
}

/** Ouvre le journal dans l'éditeur par défaut, pour pouvoir l'envoyer. */
export async function openLog(): Promise<void> {
  await call<void>("open_log", undefined, undefined);
}

// --- Bibliothèque ---------------------------------------------------------------

/**
 * Scan complet : fichiers locaux + comptes en ligne. Lent (réseau), c'est la source
 * de vérité. `null` hors Tauri → l'appelant retombe sur les données fictives.
 */
export async function scanLibrary(): Promise<GameDto[] | null> {
  return await call<GameDto[] | null>("scan_library", undefined, null);
}

/**
 * Bibliothèque du dernier scan, relue du disque : instantanée et sans réseau. Sert à
 * remplir l'écran au lancement pendant que le vrai scan tourne. Vide au premier
 * lancement (et hors Tauri).
 */
export async function cachedLibrary(): Promise<GameDto[]> {
  return await call<GameDto[]>("cached_library", undefined, []);
}

// --- Bibliothèque (masqués, favoris, jeux manuels) ------------------------------

/** Masque ou réaffiche un jeu (liste d'exclusion). Renvoie les ids masqués. */
export async function setGameHidden(id: string, hidden: boolean): Promise<string[]> {
  return await call<string[]>("set_game_hidden", { id, hidden }, []);
}

/** Épingle ou retire un jeu des favoris. Renvoie les ids favoris. */
export async function setGameFavorite(id: string, favorite: boolean): Promise<string[]> {
  return await call<string[]>("set_game_favorite", { id, favorite }, []);
}

/** Dit un jeu Xbox acheté, ou plus. La bibliothèque à jour arrive par `library-updated`. */
export async function setXboxGamePurchased(id: string, purchased: boolean): Promise<void> {
  await call<null>("set_xbox_purchased", { id, purchased }, null);
}

/** Les jeux Xbox de la bibliothèque au catalogue du PC Game Pass, par id ; `null` si inconnu. */
export async function xboxGamePass(): Promise<string[] | null> {
  return await call<string[] | null>("xbox_game_pass", undefined, null);
}

/**
 * Ajoute un jeu saisi manuellement (persisté dans `manual_games.json`).
 * Renvoie la liste à jour des jeux manuels (ou `null` hors Tauri).
 *
 * ⚠️ L'erreur du backend remonte, ici comme dans `updateManualGame` : « Fichier
 * introuvable », « Ce jeu est déjà dans ta bibliothèque » sont écrits pour être montrés
 * dans le formulaire. Avalée, elle refermait la modale sans rien ajouter ni rien dire.
 */
export async function addManualGame(input: ManualInput): Promise<GameDto[] | null> {
  if (!(await inTauri())) return null;
  return await callOrThrow<GameDto[]>("add_manual_game", { input });
}

/** Met à jour un jeu manuel existant. Renvoie la liste à jour (ou `null` hors Tauri). */
export async function updateManualGame(
  id: string,
  input: ManualInput,
): Promise<GameDto[] | null> {
  if (!(await inTauri())) return null;
  return await callOrThrow<GameDto[]>("update_manual_game", { id, input });
}

/**
 * Regarde un fichier choisi ou déposé dans « Ajouter un jeu » : titre deviné, vraie cible
 * et arguments d'un raccourci, dossier du jeu. L'erreur (fichier introuvable) remonte.
 * `null` hors Tauri.
 */
export async function inspectGameTarget(path: string): Promise<TargetInspection | null> {
  if (!(await inTauri())) return null;
  return await callOrThrow<TargetInspection>("inspect_game_target", { path });
}

/**
 * Fiches IGDB qui correspondent à un titre, pour en choisir une. L'erreur (base
 * injoignable, trop de recherches) remonte, à distinguer d'une liste vide.
 *
 * ⚠️ Le quota d'IGDB est partagé par tous les joueurs : à n'appeler que sur une action de
 * l'utilisateur, jamais à chaque frappe.
 */
export async function searchGameSheets(title: string): Promise<GameSheet[]> {
  if (!(await inTauri())) return [];
  return await callOrThrow<GameSheet[]>("search_game_sheets", { title });
}

/** Un jeu trouvé sur ce PC, proposé dans « Ajouter un jeu ». */
export interface Suggestion {
  title: string;
  launchTarget: string;
  installDir?: string | null;
  /** `dossier` : un sous-dossier d'un dossier de jeux ; `windows` : la liste de la Game Bar. */
  source: "dossier" | "windows";
}

/** Les propositions du moment, les dossiers de jeux retenus, le nombre de refus. */
export interface Propositions {
  jeux: Suggestion[];
  dossiers: string[];
  ignores: number;
}

const AUCUNE_PROPOSITION: Propositions = { jeux: [], dossiers: [], ignores: 0 };

/** Jeux trouvés sur ce PC que la bibliothèque n'a pas (rien hors Tauri). */
export async function gameSuggestions(): Promise<Propositions> {
  if (!(await inTauri())) return AUCUNE_PROPOSITION;
  return await callOrThrow<Propositions>("game_suggestions");
}

/** Ajoute ou retire un dossier de jeux ; rend les propositions à jour. L'erreur remonte. */
export async function setGameFolder(path: string, retenu: boolean): Promise<Propositions> {
  if (!(await inTauri())) return AUCUNE_PROPOSITION;
  return await callOrThrow<Propositions>("set_game_folder", { path, retenu });
}

/** « Ignorer » une proposition : elle ne revient plus. */
export async function ignoreGameSuggestion(exe: string): Promise<void> {
  await call<void>("ignore_game_suggestion", { exe }, undefined);
}

/** Réaffiche les propositions ignorées ; rend les propositions à jour. */
export async function resetIgnoredSuggestions(): Promise<Propositions> {
  if (!(await inTauri())) return AUCUNE_PROPOSITION;
  return await callOrThrow<Propositions>("reset_ignored_suggestions");
}

/**
 * Ajoute plusieurs jeux d'un coup. Rend la liste à jour des jeux manuels et un message
 * par jeu refusé (introuvable, déjà présent…) ; `null` hors Tauri.
 */
export async function addManualGames(inputs: ManualInput[]): Promise<{ jeux: GameDto[]; refus: string[] } | null> {
  if (!(await inTauri())) return null;
  return await callOrThrow<{ jeux: GameDto[]; refus: string[] }>("add_manual_games", { inputs });
}

/**
 * Fichiers déposés sur la fenêtre depuis l'Explorateur. `survol` suit l'entrée et la
 * sortie du glisser, `depose` reçoit les chemins. Renvoie la fonction de désabonnement
 * (sans effet hors Tauri, où le navigateur ne donne pas de chemin).
 */
export async function onFileDrop(
  depose: (chemins: string[]) => void,
  survol: (dessus: boolean) => void,
): Promise<() => void> {
  if (!hasTauriRuntime()) return () => {};
  try {
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    return await getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "enter" || e.payload.type === "over") survol(true);
      else if (e.payload.type === "leave") survol(false);
      else if (e.payload.type === "drop") {
        survol(false);
        depose(e.payload.paths);
      }
    });
  } catch {
    return () => {};
  }
}

/** Retire un jeu manuel par son id. Renvoie la liste à jour (ou `null` hors Tauri). */
export async function removeManualGame(id: string): Promise<GameDto[] | null> {
  return await call<GameDto[] | null>("remove_manual_game", { id }, null);
}

/** « Marquer comme désinstallé » un jeu hors launcher : il reste, non installé. */
export async function markGameUninstalled(id: string): Promise<GameDto | null> {
  return await call<GameDto | null>("mark_game_uninstalled", { id }, null);
}

/** « Localiser le jeu… » : sa nouvelle cible. L'erreur (fichier introuvable) remonte. */
export async function locateGame(id: string, path: string): Promise<GameDto> {
  return await callOrThrow<GameDto>("locate_game", { id, path });
}

/** Un exécutable refusé (« Ce n'est pas un jeu, l'oublier »), cf. `platforms::detected::JeuOublie`. */
export interface JeuOublie {
  exe: string;
  titre: string;
  /** L'exécutable est encore sur le disque. */
  present: boolean;
}

/** Les jeux détectés qu'on a oubliés, pour revenir sur un refus (Réglages). */
export async function forgottenGames(): Promise<JeuOublie[]> {
  return await call<JeuOublie[]>("forgotten_games", {}, []);
}

/** Remet un jeu oublié dans la bibliothèque, et le rend. */
export async function restoreForgottenGame(exe: string): Promise<GameDto | null> {
  return await call<GameDto | null>("restore_forgotten_game", { exe }, null);
}

// --- Sélecteurs de fichiers natifs ----------------------------------------------

interface PickFilter {
  name: string;
  extensions: string[];
}

/**
 * Ouvre l'explorateur Windows pour choisir un fichier. Renvoie le chemin, ou `null`
 * si l'utilisateur annule (et hors Tauri, où aucun dialogue natif n'existe).
 */
export async function pickFile(title: string, filters?: PickFilter[]): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ title, multiple: false, directory: false, filters });
    return typeof res === "string" ? res : null;
  } catch {
    return null;
  }
}

/** Comme [`pickFile`] mais pour choisir un dossier. */
export async function pickFolder(title: string): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ title, multiple: false, directory: true });
    return typeof res === "string" ? res : null;
  } catch {
    return null;
  }
}

/**
 * Rend affichable une jaquette choisie sur le disque : la webview ne peut pas charger
 * un `C:\…` brut, il lui faut une URL du protocole `asset` (activé dans `tauri.conf.json`).
 * Les URL http(s)/data déjà utilisables sont renvoyées telles quelles.
 */
export function displayableCover(url: string): string {
  if (/^(https?|data|blob|asset):/i.test(url)) return url;
  if (!hasTauriRuntime()) return url;
  try {
    // Import statique impossible (le module lit `window.__TAURI_INTERNALS__` à l'appel).
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { convertFileSrc(p: string, protocol?: string): string };
    }).__TAURI_INTERNALS__;
    return internals.convertFileSrc(url);
  } catch {
    return url;
  }
}

// --- Boutique -------------------------------------------------------------------

/**
 * Boutique — vitrine : une page de jeux mis en avant / en promo, selon le tri
 * (`featured`, `savings`, `price`, `recent`, `rating`). Renvoie `null` hors Tauri.
 */
export async function storeDeals(
  page: number,
  sort: string,
): Promise<StoreItem[] | null> {
  return await call<StoreItem[] | null>("store_deals", { page, sort }, null);
}

/**
 * Boutique — dans combien de secondes redemander ce que le comparateur n'a pas pu donner ; 0 s'il
 * répond. À lire juste après un chargement (`useReprise`).
 */
export async function storeReprise(): Promise<number> {
  return await call<number>("store_reprise", undefined, 0);
}

/**
 * Boutique — accueil : vedette et meilleures ventes (Steam, pays de la région), promos
 * du moment et jeux offerts (comparateur). Renvoie `null` hors Tauri.
 */
export async function storeHome(): Promise<StoreHome | null> {
  return await call<StoreHome | null>("store_home", undefined, null);
}

/** Boutique — un rayon chargé à la demande (`tag` : tag Steam, pour `genre`). `null` hors Tauri. */
export async function storeShelf(kind: StoreShelfKind, tag?: number): Promise<StoreShelfItem[] | null> {
  return await call<StoreShelfItem[] | null>("store_shelf", { kind, tag: tag ?? null }, null);
}

/**
 * La page à partager pour un jeu (Steam, sinon Epic, GOG, site officiel, d'après IGDB).
 * `id` : un jeu de la bibliothèque ; `null` (fiche de la Boutique) : cherché par son titre.
 * `null` hors Tauri ou si rien n'est connu.
 */
export async function lienPartage(id: string | null, titre: string): Promise<string | null> {
  return await call<string | null>("lien_partage", { id, titre }, null);
}

/** Boutique — les tags du menu « Catégories », dans l'ordre de Steam. `null` hors Tauri ou en panne. */
export async function storeTags(): Promise<StoreTag[] | null> {
  return await call<StoreTag[] | null>("store_tags", undefined, null);
}

/** Boutique — une page de jeux qui ont tous ces tags. `null` hors Tauri ou si Steam ne répond pas. */
export async function storeBrowse(tags: number[], sort: StoreBrowseSort, page: number): Promise<StoreBrowse | null> {
  return await call<StoreBrowse | null>("store_browse", { tags, sort, page }, null);
}

/** Boutique — bas de la fiche produit : contenus additionnels et jeux similaires. `null` hors Tauri. */
export async function storeGameExtras(appId: number, dlc: number[], tags: number[]): Promise<StoreExtras | null> {
  return await call<StoreExtras | null>("store_game_extras", { appId, dlc, tags }, null);
}

/** Boutique — recherche de jeux par titre, jeux sans offre compris (prix `null`). Renvoie `null` hors Tauri. */
export async function storeSearch(query: string): Promise<StoreGridItem[] | null> {
  return await call<StoreGridItem[] | null>("store_search", { query }, null);
}

/** Boutique — suggestions d'autocomplétion (léger). `null` hors Tauri. */
export async function storeSuggest(query: string): Promise<StoreSuggestion[] | null> {
  return await call<StoreSuggestion[] | null>("store_suggest", { query }, null);
}

/**
 * Boutique — l'identifiant de la fiche d'un jeu Steam, par son appid (exact, sans
 * recherche par titre). `null` hors Tauri ou si le comparateur ne connaît pas le jeu.
 */
export async function storeIdForSteam(appId: number): Promise<string | null> {
  return await call<string | null>("store_id_for_steam", { appId }, null);
}

/** Boutique — fiche produit (comparatif de prix + méta IGDB). `null` hors Tauri. */
export async function storeGame(gameId: string): Promise<StoreGame | null> {
  return await call<StoreGame | null>("store_game", { gameId }, null);
}

/** Boutique — ce qu'IGDB ajoute à une fiche qui ne l'a pas attendu (`aCompleter`). `null` hors Tauri. */
export async function storeGameComplement(appId: number, title: string): Promise<GameMeta | null> {
  return await call<GameMeta | null>("store_game_complement", { appId, title }, null);
}

/**
 * Boutique — l'adresse d'un jeu sur Instant Gaming, pour le bouton de la fiche. Une adresse, jamais
 * un prix (accord avec IsThereAnyDeal). `null` s'il n'y est pas, si le site n'a pas répondu, ou
 * hors Tauri : le bouton ouvre alors la recherche.
 */
export async function storeLienInstantGaming(title: string, appId: number | null): Promise<string | null> {
  return await call<string | null>("store_instant_gaming", { title, appId }, null);
}

/** Renvoie les boutiques masquées (revendeurs exclus), persistées côté Rust. `null` hors Tauri. */
export async function getExcludedStores(): Promise<string[] | null> {
  return await call<string[] | null>("get_excluded_stores", undefined, null);
}

/** Masque ou réaffiche une boutique (revendeur). Renvoie les noms exclus à jour. */
export async function setStoreExcluded(name: string, excluded: boolean): Promise<string[] | null> {
  return await call<string[] | null>("set_store_excluded", { name, excluded }, null);
}

/** Le tuto du premier lancement reste-t-il à faire ? Jamais hors de l'application. */
export async function tutoAFaire(): Promise<boolean> {
  return await call<boolean>("tuto_a_faire", undefined, false);
}

/** Le tuto est terminé ou passé : il ne se remontrera plus de lui-même. */
export async function tutoFait(): Promise<void> {
  await call<void>("tuto_fait", undefined, undefined);
}

/** Réaffiche toutes les boutiques (vide la liste d'exclusion). Renvoie la liste vide. */
export async function clearExcludedStores(): Promise<string[] | null> {
  return await call<string[] | null>("clear_excluded_stores", undefined, null);
}

/** Remplace toute la liste : celle du compte, reçue d'un autre appareil. */
export async function replaceExcludedStores(stores: string[]): Promise<string[] | null> {
  return await call<string[] | null>("replace_excluded_stores", { stores }, null);
}

/** Enregistre la liste sur le compte. Lève en cas d'échec : l'envoi sera retenté. */
export async function toriiSetHiddenStores(stores: string[]): Promise<void> {
  await social<unknown>("torii_set_hidden_stores", { stores });
}

/** Ouvre un lien externe (achat) dans le navigateur par défaut, hors de l'app. */
export async function openExternal(url: string): Promise<void> {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch {
    // Hors Tauri (preview navigateur) : ouverture classique.
    window.open(url, "_blank", "noopener");
  }
}

// --- Page web intégrée (`page_web.rs`) -------------------------------------------
// Une WebView posée dans la fenêtre, à l'emplacement que lui réserve `PageWeb.vue`.

/** Emplacement de la page, en pixels CSS depuis le coin de la fenêtre. */
export interface BornesPage {
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
}

/** Ce que la page dit d'elle-même, à chaque changement. */
export interface EtatPage {
  url: string;
  titre: string;
  chargement: boolean;
  peutReculer: boolean;
  peutAvancer: boolean;
}

/** Ouvre la page (ou y renvoie celle qui est ouverte). L'erreur remonte : elle s'affiche. */
export async function pageOuvrir(url: string, bornes: BornesPage): Promise<void> {
  await callOrThrow<void>("page_ouvrir", { url, bornes });
}

export async function pageBornes(bornes: BornesPage): Promise<void> {
  await call<void>("page_bornes", { bornes }, undefined);
}

export async function pageVisible(visible: boolean): Promise<void> {
  await call<void>("page_visible", { visible }, undefined);
}

export async function pageFermer(): Promise<void> {
  await call<void>("page_fermer", undefined, undefined);
}

export async function pageAction(action: "precedent" | "suivant" | "recharger"): Promise<void> {
  await call<void>("page_action", { action }, undefined);
}

export async function onPageWeb(cb: (etat: EtatPage) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<EtatPage>("page-web", (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

// --- Wishlist -------------------------------------------------------------------

/** Wishlist unifiée (Steam native ∪ Torii) enrichie de prix. `null` hors Tauri (→ mock). */
export async function wishlistAll(): Promise<WishlistItem[] | null> {
  return await call<WishlistItem[] | null>("wishlist_all", undefined, null);
}

/**
 * Sortie des jeux de la wishlist selon Steam, par appid (calendrier des sorties). `null` si
 * elle n'a pas pu être lue, ou hors Tauri (→ données fictives).
 */
export async function wishlistSorties(appIds: number[]): Promise<Record<string, Sortie> | null> {
  return await call<Record<string, Sortie> | null>("wishlist_sorties", { appIds }, null);
}

/**
 * Abonnements (Game Pass…) de ces jeux (ids ITAD, 200 au plus). Un jeu sans abonnement a une
 * liste vide ; `null` si le comparateur n'a pas répondu, ou hors Tauri (→ données fictives).
 */
export async function storeAbonnements(ids: string[]): Promise<Record<string, Abonnement[]> | null> {
  return await call<Record<string, Abonnement[]> | null>("store_abonnements", { ids }, null);
}

/**
 * Formules du Game Pass (Essential, Premium, Ultimate, PC) qui comprennent ce jeu, et son
 * produit PC, d'après Microsoft. Vide s'il ne le trouve pas ; `null` s'il n'a pas répondu, ou hors Tauri.
 */
export async function storeFormulesGamePass(titre: string): Promise<JeuGamePass | null> {
  return await call<JeuGamePass | null>("store_gamepass_formules", { titre }, null);
}

/** Le catalogue du PC Game Pass. `null` si Microsoft n'a pas répondu, ou hors Tauri. */
export async function gamepassCatalogue(): Promise<CatalogueGamePass | null> {
  return await call<CatalogueGamePass | null>("gamepass_catalogue", undefined, null);
}

/** Les fiches de produits du catalogue, 60 au plus par appel. `null` si le Store n'a pas répondu. */
export async function gamepassFiches(ids: string[]): Promise<JeuCatalogue[] | null> {
  return await call<JeuCatalogue[] | null>("gamepass_fiches", { ids }, null);
}

/** Les titres anglais d'un jeu du catalogue, ceux que connaît le comparateur de prix. */
export async function gamepassTitresAnglais(id: string): Promise<string[] | null> {
  return await call<string[] | null>("gamepass_titres_anglais", { id }, null);
}

/** Ids (ITAD) présents dans la wishlist Torii (état des boutons ♥). [] hors Tauri. */
export async function wishlistIds(): Promise<string[]> {
  return await call<string[]>("wishlist_ids", undefined, []);
}

/**
 * Une commande de la wishlist sur le web, où le compte en est la seule copie : un échec se
 * dit (`null`), au lieu de laisser croire au cœur qu'il a été retenu.
 */
async function wishlistWeb<T>(cmd: string, args: Args): Promise<T | null> {
  try {
    return await commandeWeb<T>(cmd, args);
  } catch (err) {
    console.error(`[torii] échec de ${cmd}`, err);
    return null;
  }
}

/**
 * Ajoute un jeu à la wishlist Torii (et à Steam en bonus si le jeu y existe).
 * Renvoie `true` si le push vers Steam a réussi. No-op → false hors Tauri. `null` si le web
 * n'a pas pu l'enregistrer sur le compte.
 */
export async function wishlistAdd(id: string, title: string, coverUrl?: string | null): Promise<boolean | null> {
  const args = { id, title, coverUrl: coverUrl ?? null };
  if (MODE_WEB) return await wishlistWeb<boolean>("wishlist_add", args);
  return await call<boolean>("wishlist_add", args, false);
}

/** Retire un jeu de la wishlist Torii (et de Steam si applicable). `false` si le web n'a pas pu. */
export async function wishlistRemove(id: string): Promise<boolean> {
  if (MODE_WEB) return (await wishlistWeb<unknown>("wishlist_remove", { id })) !== null;
  await call<void>("wishlist_remove", { id }, undefined);
  return true;
}

/**
 * Aligne la wishlist de ce PC et celle du compte Torii (`wishlist_compte.rs`). `true` si celle
 * du PC a changé. Rien à faire sur le web, où le compte est la wishlist.
 */
export async function wishlistSync(): Promise<boolean> {
  return await call<boolean>("wishlist_sync", undefined, false);
}

/**
 * Aligne les jeux hors launcher de ce PC et ceux du compte Torii (`hors_launcher_compte.rs`).
 * `true` si ceux du PC ont changé : la bibliothèque recomposée arrive alors par
 * `library-updated`. Rien à faire sur le web, qui voit ces jeux dans la bibliothèque déposée.
 */
export async function horsLauncherSync(): Promise<boolean> {
  return await call<boolean>("hors_launcher_sync", undefined, false);
}

// --- Steam (amis, profil, succès) -----------------------------------------------

/** Liste d'amis Steam + présence (vide si Steam non connecté). `null` hors Tauri. */
export async function steamFriends(): Promise<Friend[] | null> {
  return await call<Friend[] | null>("steam_friends", undefined, null);
}

/** Jeux en commun avec les amis Steam. `null` hors Tauri (→ mock). */
export async function friendsCommon(force = false): Promise<FriendsCommon | null> {
  return await call<FriendsCommon | null>("friends_common", { force }, null);
}

/**
 * Profil Steam de l'utilisateur (pseudo + avatar). `null` si non connecté ou en cas
 * d'échec ; hors Tauri (preview), profil fictif pour la maquette.
 */
export async function steamMe(): Promise<SteamProfile | null> {
  if (modeDemo()) return MOCK_PROFILE;
  return await call<SteamProfile | null>("steam_me", undefined, null);
}

/**
 * Succès Steam d'un jeu (`appid`). `null` pour un jeu non-Steam, sans succès, ou si
 * Steam n'est pas connecté. Hors Tauri (preview) : jeu de succès fictif pour la maquette.
 */
export async function steamAchievements(appid: string): Promise<SteamAchievements | null> {
  if (modeDemo()) return mockAchievements();
  return await call<SteamAchievements | null>("steam_achievements", { appid: Number(appid) }, null);
}

/**
 * Ce que Steam ajoute à la fiche d'un jeu de la bibliothèque, si le jeu y est relié avec
 * certitude. `steamAppid` : le jeu est aussi possédé sur Steam (succès et contenus
 * additionnels possédés n'ont de sens que là). `null` hors Tauri, faute de lien ou de réponse.
 */
export async function ownedGameSheet(game: Game, steamAppid: string | null): Promise<OwnedGameSheet | null> {
  return await call<OwnedGameSheet | null>(
    "owned_game_sheet",
    { id: game.id, title: game.title, platform: game.platform, steamAppid: steamAppid ? Number(steamAppid) : null },
    null,
  );
}

/**
 * Nombre de joueurs en ce moment sur un jeu Steam (`appid`), via l'API publique.
 * `null` si indisponible ; valeur fictive hors Tauri (preview).
 */
export async function steamCurrentPlayers(appid: string): Promise<number | null> {
  if (modeDemo()) return 40356; // mock preview
  return await call<number | null>("steam_current_players", { appid: Number(appid) }, null);
}

// --- Application (fenêtre, caches, mises à jour) ---------------------------------

/** Affiche une notification système (no-op hors Tauri). */
export async function notify(title: string, body: string): Promise<void> {
  await call<void>("notify_user", { title, body }, undefined);
}

/**
 * Vide les caches de métadonnées/jaquettes/prix. Renvoie le nombre de fichiers
 * supprimés, ou null hors Tauri.
 */
export async function clearCaches(): Promise<number | null> {
  return await call<number | null>("clear_caches", undefined, null);
}

/** Préférences de fenêtre (démarrage minimisé, fermeture dans le tray). */
export interface WindowPrefs {
  startMinimized: boolean;
  closeToTray: boolean;
}

export async function getWindowPrefs(): Promise<WindowPrefs> {
  return await call<WindowPrefs>("get_window_prefs", undefined, {
    startMinimized: false,
    closeToTray: false,
  });
}

export async function setWindowPrefs(prefs: WindowPrefs): Promise<void> {
  await call<void>(
    "set_window_prefs",
    { startMinimized: prefs.startMinimized, closeToTray: prefs.closeToTray },
    undefined,
  );
}

/** Indique si Torii démarre automatiquement avec Windows (false hors Tauri). */
export async function getAutostart(): Promise<boolean> {
  return await call<boolean>("get_autostart", undefined, false);
}

/**
 * Active/désactive le démarrage automatique avec Windows. Renvoie l'état effectif
 * (hors Tauri : renvoie la valeur demandée, sans effet).
 */
export async function setAutostart(enabled: boolean): Promise<boolean> {
  return await call<boolean>("set_autostart", { enabled }, enabled);
}

/** Version de l'application (depuis Tauri), ou null hors Tauri. */
export async function appVersion(): Promise<string | null> {
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return null;
  }
}

// --- Données fictives (preview web hors Tauri) -----------------------------------

/**
 * ⚠️ Ce profil est PUBLIE : il alimente la demo en ligne du site. Il portait le vrai
 * pseudo et la vraie photo Steam du developpeur — donnees personnelles, mises en scene
 * dans une fausse bibliotheque sur une page publique. Pseudo invente, avatar genere.
 */
const MOCK_PROFILE: SteamProfile = {
  steamId: "0",
  name: "PixelRonin",
  avatarUrl: avatarFictif("P", "#6d4bd6", "#c0399a"),
  profileUrl: "#",
};


function mockAchievements(): SteamAchievements {
  const icon = (h: string) =>
    `https://shared.fastly.steamstatic.com/community_assets/images/apps/1086940/${h}.jpg`;
  return {
    unlocked: 3,
    total: 6,
    items: [
      { name: t("demo.succes.nom3"), description: t("demo.succes.desc3"), icon: icon("3c6d05ff648b66925238963a658ee307e31ff870"), unlocked: true, unlockedAt: 1706275860, rarete: 41.2, cache: false },
      { name: t("demo.succes.nom2"), description: t("demo.succes.desc2"), icon: icon("628cdbbfd2e731735e4817252ce6633bf3bcd8ed"), unlocked: true, unlockedAt: 1700378640, rarete: 63.5, cache: false },
      { name: t("demo.succes.nom1"), description: t("demo.succes.desc1"), icon: icon("0cb31fd9ec036550a374aa702a37464a98da3bfa"), unlocked: true, unlockedAt: 1693384080, rarete: 87.9, cache: false },
      { name: t("demo.succes.nom5"), description: t("demo.succes.desc5"), icon: icon("628cdbbfd2e731735e4817252ce6633bf3bcd8ed"), unlocked: false, rarete: 36.4, progression: { actuel: 3, max: 10 }, cache: false },
      { name: t("demo.succes.nom4"), description: t("demo.succes.desc4"), icon: icon("0cb31fd9ec036550a374aa702a37464a98da3bfa"), unlocked: false, rarete: 23.1, cache: false },
      { name: "", description: "", icon: icon("0cb31fd9ec036550a374aa702a37464a98da3bfa"), unlocked: false, rarete: 4.7, cache: true },
    ],
  };
}
