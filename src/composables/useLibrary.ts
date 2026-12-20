import { computed, ref } from "vue";
import { estAMoi, fetchCachedGames, fetchGames, fromDto, mergeDuplicates } from "../data/games";
import { estHorsLauncher } from "../data/platforms";
import { relativeTime } from "../lib/covers";
import {
  addManualGame,
  addManualGames,
  enrichGame,
  enrichIgdb,
  installGame,
  launchGame,
  locateGame,
  markGameUninstalled,
  pickFile,
  recordLaunch,
  refreshGameInfo,
  removeManualGame,
  restoreForgottenGame,
  updateManualGame,
  setGameFavorite,
  setGameHidden,
  setXboxGamePurchased,
  startGameWatch,
  type ManualInput,
} from "../lib/tauri";
import { MODE_WEB, VISITEURS_ADMIS } from "../lib/mode";
import { sessionPresente } from "../lib/web";
import { usePreferences } from "./usePreferences";
import { showToast } from "./useToast";
import { signalerJeuxHorsLauncher } from "./useHorsLauncherCompte";
import { t } from "../i18n";
import type { Game, GameDto, LibraryFilter } from "../types";

const { prefs } = usePreferences();

const games = ref<Game[]>([]);
const loading = ref(false);
/** false tant que le tout premier scan n'a pas abouti (pilote l'écran de démarrage). */
const booted = ref(false);
/** Le dernier relevé a échoué : ce qu'on affiche n'est peut-être pas à jour, ou manque. */
const echec = ref(false);
const enrichingId = ref<string | null>(null);
let started = false;

// Jeux déjà enrichis (ou en cours) dans cette session : on ne rappelle pas l'API.
const enrichedIds = new Set<string>();

/**
 * La source par laquelle enrichir un jeu : pour une carte fusionnée, sa copie Steam ou
 * GOG si elle en a une.
 *
 * 🔑 Ces deux-là sont interrogées par IDENTIFIANT, donc sûres, et renvoient une
 * description traduite. Les autres launchers sont devinés par leur titre, et une
 * devinette n'a pas le droit de remplacer la description d'IGDB (anglaise). Rainbow Six
 * Siege, possédé sur Ubisoft ET Steam, affichait ainsi l'anglais parce que la carte
 * avait pris la copie Ubisoft comme principale.
 */
function sourceSure(game: Game): Game {
  if (game.platform === "steam" || game.platform === "gog") return game;
  const s = game.sources?.find((x) => x.id && (x.platform === "steam" || x.platform === "gog"));
  if (!s?.id) return game;
  return { ...game, id: s.id, platform: s.platform, launchTarget: s.launchTarget, installed: s.installed };
}

/**
 * Enrichit un jeu à la demande (ouverture de sa vue détail) : description,
 * captures, développeur, année, genre. N'écrase jamais une donnée déjà présente,
 * ne s'exécute qu'une fois par jeu, et met à jour le store de façon réactive.
 */
async function ensureEnriched(id: string) {
  if (enrichedIds.has(id)) return;
  const game = games.value.find((g) => g.id === id);
  if (!game) return;
  enrichedIds.add(id);

  enrichingId.value = id;
  const meta = await enrichGame(sourceSure(game));
  if (enrichingId.value === id) enrichingId.value = null;
  if (!meta) return;

  const idx = games.value.findIndex((g) => g.id === id);
  if (idx === -1) return;
  const cur = games.value[idx];
  const shots = meta.screenshots ?? undefined;
  games.value[idx] = {
    ...cur,
    // Résout les titres provisoires « App <id> » des jeux possédés.
    title: cur.title.startsWith("App ") && meta.name ? meta.name : cur.title,
    genre: cur.genre ?? meta.genre ?? undefined,
    /**
     * 🔑 Seule exception à la règle « ne pas écraser ce qui est déjà là » : une
     * description **française** l'emporte sur celle d'IGDB, qui n'existe qu'en anglais.
     *
     * Sans ça, franciser les sources n'aurait presque rien changé à l'écran : IGDB
     * remplit les descriptions **en masse au chargement**, donc `cur.description` était
     * déjà pris quand cet enrichissement à la demande arrive, et sa version française
     * partait à la poubelle.
     *
     * `meta.localized` restreint le remplacement aux sources identifiées par un
     * identifiant sûr (appid Steam, id produit GOG). Le repli « recherche Steam par
     * titre » (Epic, manuel) ne l'a pas : il peut se tromper de jeu, et une description
     * française du mauvais jeu serait pire qu'une bonne description anglaise.
     */
    description:
      (meta.localized ? meta.description : null) ?? cur.description ?? meta.description ?? undefined,
    // La fiche signale une description restée en anglais (IGDB) : il faut donc savoir d'où
    // vient celle qu'on garde. Une devinette par titre n'est ni l'une ni l'autre.
    descriptionSource:
      meta.localized && meta.description ? "locale" : cur.description ? cur.descriptionSource : undefined,
    developer: cur.developer ?? meta.developer ?? undefined,
    year: cur.year ?? meta.year ?? undefined,
    coverUrl: cur.coverUrl ?? meta.coverUrl ?? undefined,
    heroUrl: cur.heroUrl ?? meta.heroUrl ?? undefined,
    screenshots: cur.screenshots?.length ? cur.screenshots : shots,
    // Taille de téléchargement (jeu non installé) : 0/absent = à compléter.
    sizeGb: cur.sizeGb ? cur.sizeGb : meta.sizeGb ?? undefined,
  };
}

/**
 * Redemande tout d'un jeu, en ignorant les caches (bouton « Actualiser les infos »).
 *
 * ⚠️ Contrairement aux fusions ci-dessus, celle-ci ÉCRASE : c'est tout son intérêt. Elle
 * rejoue leur ordre de priorité à partir des seules réponses fraîches — visuel du
 * launcher puis IGDB, description traduite d'une source sûre puis IGDB.
 */
async function refreshInfo(id: string) {
  const game = games.value.find((g) => g.id === id);
  if (!game) return;
  enrichingId.value = id;
  try {
    const r = await refreshGameInfo(sourceSure(game));
    if (!r) return;
    const idx = games.value.findIndex((g) => g.id === id);
    if (idx === -1) return;
    const cur = games.value[idx];
    const { meta, igdb } = r;
    const shots = igdb?.screenshots?.length ? igdb.screenshots : meta.screenshots ?? [];
    games.value[idx] = {
      ...cur,
      title: cur.title.startsWith("App ") && meta.name ? meta.name : cur.title,
      genre: igdb?.genre ?? meta.genre ?? cur.genre,
      tags: igdb?.tags?.length ? igdb.tags : cur.tags,
      description:
        (meta.localized ? meta.description : null) ?? igdb?.description ?? meta.description ?? cur.description,
      descriptionSource:
        meta.localized && meta.description
          ? "locale"
          : igdb?.description
            ? "igdb"
            : meta.description
              ? undefined
              : cur.descriptionSource,
      developer: igdb?.developer ?? meta.developer ?? cur.developer,
      year: igdb?.year ?? meta.year ?? cur.year,
      coverUrl: r.coverUrl ?? cur.coverUrl ?? igdb?.coverUrl ?? undefined,
      heroUrl: r.heroUrl ?? cur.heroUrl ?? igdb?.heroUrl ?? undefined,
      coverAlt: igdb?.coverUrl ?? cur.coverAlt,
      heroAlt: igdb?.heroUrl ?? cur.heroAlt,
      screenshots: shots.length ? shots : cur.screenshots,
      sizeGb: cur.sizeGb ? cur.sizeGb : meta.sizeGb ?? undefined,
    };
    enrichedIds.add(id);
  } finally {
    if (enrichingId.value === id) enrichingId.value = null;
  }
}

/** Le repli sur le cache disque ne sert qu'au tout premier affichage de la session. */
let usedCache = false;
/** Passe à true dès que le scan complet a répondu : le cache ne doit plus rien écraser. */
let freshLoaded = false;

function load() {
  if (started) return;
  // Sur le web, rien à charger avant la connexion : `App.vue` rappelle ensuite. Un visiteur admis
  // n'attend rien : se dire prêt, sinon l'écran de démarrage ne partirait jamais.
  if (MODE_WEB && !sessionPresente()) {
    booted.value = VISITEURS_ADMIS;
    return;
  }
  started = true;
  loading.value = true;

  // 1) Affichage immédiat de la bibliothèque du dernier scan (lecture disque, zéro
  //    réseau) : l'écran de démarrage s'efface tout de suite au lieu d'attendre les
  //    allers-retours Steam/GOG/Epic. Ignoré si le scan complet a déjà répondu.
  if (!usedCache) {
    usedCache = true;
    void fetchCachedGames().then((list) => {
      if (freshLoaded || !list.length) return;
      games.value = mergeDuplicates(list);
      booted.value = true;
    });
  }

  // 2) Scan complet : remplace la liste affichée dès qu'il arrive.
  fetchGames()
    .then((list) => {
      freshLoaded = true;
      echec.value = list === null;
      // Une panne garde ce qu'on affiche déjà : jamais une liste vide à la place.
      if (list === null) return;
      // Fusionne les doublons cross-plateforme en cartes uniques multi-sources.
      games.value = mergeDuplicates(list);
      // En tâche de fond : IGDB peuple toute la métadonnée descriptive.
      void fillIgdb();
    })
    .finally(() => {
      loading.value = false;
      booted.value = true;
    });
}

/**
 * Source unique de métadonnée descriptive : IGDB (cross-plateforme) peuple genre,
 * description, captures, hero, studio, année et complète les jaquettes manquantes.
 * Fusion réactive au fil des lots, SANS écraser ce que le launcher a déjà fourni
 * (jaquette native prioritaire, IGDB en repli — décision utilisateur).
 *
 * Les catégories (tags) suivent la règle inverse : le backend en calcule la version la
 * plus sûre, donc la dernière reçue gagne. ⚠️ Une mise à jour peut ne porter QUE des
 * catégories (celles des jeux Steam partent avant IGDB) : un champ absent ne doit
 * jamais effacer ce qu'on avait.
 */
async function fillIgdb() {
  // Une passe à la fois : la première peut durer des minutes sur une grosse bibliothèque
  // hors Steam, et ses lots arrivent par un événement global que deux passes
  // simultanées recevraient chacune en double. Une demande pendant une passe en relance
  // une seule à la fin, sur la bibliothèque du moment.
  if (igdbEnCours) {
    igdbARelancer = true;
    return;
  }
  igdbEnCours = true;
  try {
    do {
      igdbARelancer = false;
      await passeIgdb();
    } while (igdbARelancer);
  } finally {
    igdbEnCours = false;
  }
}

let igdbEnCours = false;
let igdbARelancer = false;

async function passeIgdb() {
  await enrichIgdb((updates) => {
    if (!updates.length) return;
    const byId = new Map(updates.map((u) => [u.id, u]));
    games.value = games.value.map((g) => {
      const u = byId.get(g.id);
      if (!u) return g;
      return {
        ...g,
        genre: g.genre ?? u.genre ?? undefined,
        tags: u.tags?.length ? u.tags : g.tags,
        description: g.description ?? u.description ?? undefined,
        descriptionSource: g.description ? g.descriptionSource : u.description ? "igdb" : undefined,
        developer: g.developer ?? u.developer ?? undefined,
        year: g.year ?? u.year ?? undefined,
        // Jaquette/hero : launcher d'abord, IGDB en repli.
        coverUrl: g.coverUrl ?? u.coverUrl ?? undefined,
        heroUrl: g.heroUrl ?? u.heroUrl ?? undefined,
        coverAlt: u.coverUrl ?? g.coverAlt,
        heroAlt: u.heroUrl ?? g.heroAlt,
        screenshots: g.screenshots?.length
          ? g.screenshots
          : u.screenshots?.length
            ? u.screenshots
            : undefined,
      };
    });
  });
}

/**
 * Bibliothèque recalculée par la veille du backend (jeu installé, désinstallé, acheté) :
 * remplace la liste SANS écran de chargement ni nouvel enrichissement de tout.
 *
 * 🔑 Le relevé ne porte que ce que disent les launchers. Ce qu'IGDB et les fiches ont
 * apporté depuis (genre, description, captures, visuels de réserve…) est repris de la
 * carte d'avant, sinon toutes les cartes retomberaient sur leur état brut. Une carte
 * fusionnée peut changer d'id (sa copie principale est l'installée) : on la retrouve
 * donc par n'importe laquelle de ses copies.
 */
function applyUpdate(dtos: GameDto[]) {
  const avant = new Map<string, Game>();
  for (const g of games.value) {
    avant.set(g.id, g);
    for (const s of g.sources ?? []) if (s.id) avant.set(s.id, g);
  }
  let nouveaux = false;
  games.value = mergeDuplicates(dtos.map(fromDto)).map((g) => {
    const old =
      avant.get(g.id) ?? g.sources?.map((s) => (s.id ? avant.get(s.id) : undefined)).find((x) => x);
    if (!old) {
      nouveaux = true;
      return g;
    }
    return {
      ...g,
      // Titre provisoire « App <id> » déjà résolu par la fiche.
      title: g.title.startsWith("App ") && !old.title.startsWith("App ") ? old.title : g.title,
      genre: g.genre ?? old.genre,
      tags: g.tags?.length ? g.tags : old.tags,
      description: g.description ?? old.description,
      descriptionSource: g.description ? g.descriptionSource : old.descriptionSource,
      developer: g.developer ?? old.developer,
      year: g.year ?? old.year,
      coverUrl: g.coverUrl ?? old.coverUrl,
      heroUrl: g.heroUrl ?? old.heroUrl,
      coverAlt: g.coverAlt ?? old.coverAlt,
      heroAlt: g.heroAlt ?? old.heroAlt,
      screenshots: g.screenshots?.length ? g.screenshots : old.screenshots,
      achievements: g.achievements ?? old.achievements,
      // Taille de téléchargement complétée par la fiche : valable tant que le jeu n'a
      // été ni installé ni désinstallé entre-temps.
      sizeGb: g.sizeGb || g.installed !== old.installed ? g.sizeGb : old.sizeGb,
    };
  });
  freshLoaded = true;
  booted.value = true;
  // Un jeu jamais vu (acheté, installé hors compte) : IGDB le complète, le reste vient du cache.
  if (nouveaux) void fillIgdb();
}

/** Force un nouveau scan (ex: après connexion d'un compte). */
function reload() {
  started = false;
  // Les objets jeu sont recréés : on autorise un ré-enrichissement au besoin
  // (le cache disque Rust rend l'appel quasi instantané).
  enrichedIds.clear();
  load();
}

export function useLibrary() {
  load();

  /** Une carte par son id, ou par celui de l'une de ses copies : une fiche ouverte reste
   *  ouverte quand sa carte fusionnée change de copie principale. */
  const byId = (id: string | null) =>
    id
      ? games.value.find((g) => g.id === id) ??
        games.value.find((g) => g.sources?.some((s) => s.id === id)) ??
        null
      : null;

  /** Jeux mis en avant : les récents en priorité, complétés par le reste, triés du
   *  dernier joué au plus ancien (le 1er = le vrai dernier jeu joué). */
  const spotlight = computed(() => {
    const visible = games.value.filter((g) => !g.hidden);
    const recent = visible.filter((g) => g.recent);
    const pool = recent.length ? recent : visible;
    return [...pool]
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .slice(0, 5);
  });

  function matches(game: Game, filter: LibraryFilter): boolean {
    // La vue « Masqués » ne montre QUE les masqués ; toutes les autres les cachent.
    if (filter === "hidden") return !!game.hidden;
    if (game.hidden) return false;
    switch (filter) {
      case "all": return true;
      case "mine": return estAMoi(game);
      case "family": return !!game.familyShared;
      case "recent": return game.recent;
      case "favorite": return game.favorite;
      case "installed": return game.installed;
      // Ajout manuel et detection automatique : une seule categorie a l ecran.
      case "horsLauncher": return estHorsLauncher(game.platform);
      // Un jeu fusionné apparaît sous chacune de ses plateformes.
      default:
        return game.sources
          ? game.sources.some((s) => s.platform === filter)
          : game.platform === filter;
    }
  }

  /** Masque ou réaffiche un jeu ; met à jour le store et persiste côté Rust. */
  async function setHidden(id: string, hidden: boolean) {
    const idx = games.value.findIndex((g) => g.id === id);
    if (idx !== -1) games.value[idx] = { ...games.value[idx], hidden };
    await setGameHidden(id, hidden);
  }

  /** Dit un jeu Xbox acheté, ou plus : il entre dans « Mes jeux », ou en sort. */
  async function setXboxPurchased(id: string, achete: boolean) {
    const idx = games.value.findIndex((g) => g.id === id);
    if (idx === -1) return;
    const g = games.value[idx];
    const idCopie = g.sources?.find((s) => s.platform === "xbox")?.id ?? g.id;
    // Tout de suite à l'écran ; la bibliothèque recomposée suit et fait foi (`library-updated`).
    games.value[idx] = { ...g, xboxPurchased: achete, xboxAccess: !achete, familyShared: achete ? false : g.familyShared };
    await setXboxGamePurchased(idCopie, achete);
  }

  /** Épingle ou retire un jeu des favoris ; met à jour le store et persiste côté Rust. */
  async function setFavorite(id: string, favorite: boolean) {
    const idx = games.value.findIndex((g) => g.id === id);
    if (idx !== -1) games.value[idx] = { ...games.value[idx], favorite };
    await setGameFavorite(id, favorite);
  }

  /**
   * Ajoute un jeu saisi manuellement, le persiste côté Rust et l'insère dans le
   * store sans re-scanner toute la bibliothèque. Renvoie le jeu créé (ou null).
   */
  async function addManual(input: ManualInput): Promise<Game | null> {
    const list = await addManualGame(input);
    if (!list) return null;
    signalerJeuxHorsLauncher();
    // Le backend renvoie tous les jeux manuels ; on n'insère que les nouveaux.
    const known = new Set(games.value.map((g) => g.id));
    const added = list
      .filter((d) => !known.has(d.id))
      .map(fromDto)
      .map((g): Game => ({ ...g, descriptionSource: g.description ? "igdb" : undefined }));
    if (added.length) games.value = [...games.value, ...added];
    // Catégories, et tout ce que la fiche choisie n'a pas apporté : le backend connaît
    // déjà le jeu (cf. `hors_launcher_modifie`), une passe IGDB le complète.
    if (added.length) void fillIgdb();
    return added[added.length - 1] ?? null;
  }

  /**
   * Ajoute plusieurs jeux d'un coup (« Trouvés sur ce PC »). Rend les jeux ajoutés et un
   * message par jeu refusé : un refus n'empêche pas les autres.
   */
  async function addManualMany(inputs: ManualInput[]): Promise<{ ajoutes: Game[]; refus: string[] }> {
    const r = await addManualGames(inputs);
    if (!r) return { ajoutes: [], refus: [] };
    signalerJeuxHorsLauncher();
    const known = new Set(games.value.map((g) => g.id));
    const ajoutes = r.jeux.filter((d) => !known.has(d.id)).map(fromDto);
    if (ajoutes.length) {
      games.value = [...games.value, ...ajoutes];
      // Jaquettes, descriptions et catégories : la passe IGDB cherche douze titres par appel.
      void fillIgdb();
    }
    return { ajoutes, refus: r.refus };
  }

  /**
   * Met à jour un jeu hors launcher (persisté côté Rust + rafraîchi dans le store, sans
   * re-scanner).
   *
   * 🔑 On ne remplace que ce que le formulaire édite. Le reste de la carte ne vit pas dans
   * le fichier des jeux manuels — dernière session et favori ont leurs propres listes, les
   * catégories et les visuels de réserve viennent d'IGDB — et repartir du jeu relu du
   * fichier les effaçait de l'écran jusqu'au scan suivant.
   *
   * Les informations de la fiche (description, studio, captures…) ne bougent que si une
   * fiche a été choisie ou retirée dans le formulaire.
   */
  async function updateManual(id: string, input: ManualInput): Promise<Game | null> {
    const list = await updateManualGame(id, input);
    const dto = list?.find((d) => d.id === id);
    if (!dto) return null;
    signalerJeuxHorsLauncher();
    const fresh = fromDto(dto);
    const titreChange = games.value.find((g) => g.id === id)?.title !== fresh.title;
    games.value = games.value.map((g) => {
      if (g.id !== id) return g;
      const edite: Game = {
        ...g,
        // Exécutable vidé ou retrouvé : le jeu passe à « Non installé », ou en revient.
        installed: fresh.installed,
        title: fresh.title,
        launchTarget: fresh.launchTarget,
        launchArgs: fresh.launchArgs,
        installDir: fresh.installDir,
        coverUrl: fresh.coverUrl,
        coverSource: fresh.coverSource,
      };
      if (!input.fiche) return edite;
      return {
        ...edite,
        heroUrl: fresh.heroUrl,
        genre: fresh.genre,
        description: fresh.description,
        descriptionSource: fresh.description ? "igdb" : undefined,
        developer: fresh.developer,
        year: fresh.year,
        screenshots: fresh.screenshots,
        // Catégories et visuels de réserve appartenaient à l'ancienne fiche.
        tags: undefined,
        coverAlt: undefined,
        heroAlt: undefined,
      };
    });
    // Nouveau titre ou nouvelle fiche : le backend a oublié ce qu'IGDB disait de l'ancien.
    if (titreChange || input.fiche) void fillIgdb();
    return games.value.find((g) => g.id === id) ?? null;
  }

  /** Retire un jeu manuel — ou détecté (le backend route sur l'id). */
  async function removeManual(id: string) {
    await removeManualGame(id);
    games.value = games.value.filter((g) => g.id !== id);
    signalerJeuxHorsLauncher();
  }

  /** Reporte sur la carte d'un jeu hors launcher ce que le backend vient d'en dire. */
  function patchHorsLauncher(dto: GameDto) {
    games.value = games.value.map((g) =>
      g.id === dto.id
        ? {
            ...g,
            installed: dto.installed,
            launchTarget: dto.launchTarget,
            launchArgs: dto.launchArgs ?? undefined,
            installDir: dto.installDir ?? undefined,
          }
        : g,
    );
  }

  /** « Marquer comme désinstallé » : le jeu hors launcher reste dans la bibliothèque. */
  async function marquerDesinstalle(id: string) {
    const dto = await markGameUninstalled(id);
    if (dto) patchHorsLauncher(dto);
  }

  /**
   * « Localiser le jeu… » : l'exécutable d'un jeu hors launcher non installé (ou déplacé),
   * choisi dans l'explorateur. Renvoie `true` si le jeu est de nouveau installé.
   *
   * Prend l'id du jeu hors launcher lui-même : dans un jeu fusionné (le même sur Steam et
   * hors launcher), c'est celui de sa provenance, pas celui de la carte.
   */
  async function localiser(game: { id: string; title: string }): Promise<boolean> {
    const chemin = await pickFile(t("bibliotheque.localiser.titre", { titre: game.title }), [
      { name: t("comptes.ajout.programmes"), extensions: ["exe", "bat", "cmd", "lnk", "url"] },
      { name: t("comptes.ajout.tousFichiers"), extensions: ["*"] },
    ]);
    if (!chemin) return false;
    try {
      const dto = await locateGame(game.id, chemin);
      patchHorsLauncher(dto);
      signalerJeuxHorsLauncher();
      showToast(t("bibliotheque.localiser.fait", { titre: game.title }));
      return dto.installed;
    } catch (e) {
      showToast(String(e));
      return false;
    }
  }

  /** Remet dans la bibliothèque un jeu oublié (Réglages). Rend sa carte, ou `null`. */
  async function remettreOublie(exe: string): Promise<Game | null> {
    const dto = await restoreForgottenGame(exe);
    if (!dto) return null;
    signalerJeuxHorsLauncher();
    noteDetected(dto);
    // Titre deviné du chemin, sans jaquette : la passe IGDB s'en charge.
    void fillIgdb();
    return games.value.find((g) => g.id === dto.id) ?? null;
  }

  /**
   * Jeu découvert hors launcher par le surveillant de process : il entre dans la
   * bibliothèque sans attendre un scan, pour que sa carte existe pendant la partie —
   * c'est elle que « Récemment joué » et la fiche du jeu vont chercher.
   *
   * Émis deux fois : à la détection (titre deviné) puis après reconnaissance IGDB
   * (vrai titre + jaquette). Le second passage rafraîchit la carte sans toucher au
   * favori ni au masquage, qui appartiennent à l'utilisateur.
   */
  function noteDetected(dto: GameDto) {
    const fresh = fromDto(dto);
    const idx = games.value.findIndex((g) => g.id === fresh.id);
    // Un jeu repéré hors launcher (ou son vrai titre, trouvé ensuite) : le compte suivra.
    if (dto.platform === "detected") signalerJeuxHorsLauncher();
    if (idx === -1) {
      games.value = [...games.value, fresh].sort((a, b) =>
        a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
      );
      return;
    }
    const current = games.value[idx];
    games.value[idx] = {
      ...fresh,
      favorite: current.favorite,
      hidden: current.hidden,
      recent: current.recent,
      lastPlayed: current.lastPlayed ?? fresh.lastPlayed,
      lastPlayedAt: current.lastPlayedAt ?? fresh.lastPlayedAt,
    };
  }

  /**
   * Note le jeu comme joué « maintenant » (au clic sur Jouer) : met à jour le store
   * de façon optimiste (remonte dans « Récemment joué ») et persiste côté Rust. Fournit
   * une date de dernière session aux jeux sans stats de launcher.
   */
  /**
   * Action du bouton « Jouer / Installer » : lance le jeu s'il est installé (et note la
   * session), sinon déclenche son installation via le launcher — **sans** enregistrer de
   * session (installer n'est pas jouer). Centralisé pour tous les points de lancement.
   */
  function launchOrInstall(game: Game) {
    // Un jeu hors launcher n'a pas de launcher pour l'installer : on retrouve son exécutable.
    if (!game.installed && estHorsLauncher(game.platform)) {
      void localiser(game);
      return;
    }
    if (game.installed) {
      void markPlayed(game.id);
      void launchGame(game);
      // Suivi de session : minimise Torii puis rouvre la fiche à la fermeture du jeu.
      if (prefs.returnOnGameExit && game.installDir) {
        void startGameWatch(game.id, game.installDir);
      }
    } else {
      void installGame(game);
    }
  }

  /**
   * Date la dernière session d'un jeu dans le store, sans rien persister : le backend
   * l'a déjà fait. Sert au signal `game-launched` du surveillant de process, qui détecte
   * aussi les parties lancées HORS de Torii.
   */
  function notePlayed(id: string, at: number) {
    const when = at > 0 ? at : Math.floor(Date.now() / 1000);
    const idx = games.value.findIndex((g) => g.id === id);
    if (idx === -1 || (games.value[idx].lastPlayedAt ?? 0) >= when) return;
    games.value[idx] = {
      ...games.value[idx],
      lastPlayedAt: when,
      lastPlayed: relativeTime(when),
      recent: true,
    };
  }

  /** Clic sur « Jouer » : date la session tout de suite (le surveillant confirmera). */
  async function markPlayed(id: string) {
    notePlayed(id, Math.floor(Date.now() / 1000));
    await recordLaunch(id);
  }

  function filtered(filter: LibraryFilter, query: string): Game[] {
    const q = query.trim().toLowerCase();
    return games.value.filter(
      (g) => matches(g, filter) && (!q || g.title.toLowerCase().includes(q)),
    );
  }

  return {
    games,
    loading,
    booted,
    echec,
    enrichingId,
    byId,
    spotlight,
    matches,
    filtered,
    reload,
    applyUpdate,
    ensureEnriched,
    refreshInfo,
    setHidden,
    setFavorite,
    setXboxPurchased,
    addManual,
    addManualMany,
    updateManual,
    removeManual,
    marquerDesinstalle,
    localiser,
    remettreOublie,
    markPlayed,
    notePlayed,
    noteDetected,
    launchOrInstall,
  };
}
