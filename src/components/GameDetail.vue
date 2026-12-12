<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useLibrary } from "../composables/useLibrary";
import { useFichePossede } from "../composables/useFichePossede";
import { useFriendsCommon } from "../composables/useFriendsCommon";
import { usePossession } from "../composables/usePossession";
import { useGamePassXbox } from "../composables/useGamePassXbox";
import { useStore } from "../composables/useStore";
import { useUi } from "../composables/useUi";
import { useModaleDeNavigation, useNavigation } from "../composables/useNavigation";
import { avecRaccourci } from "../composables/useRaccourcis";
import { useTorii } from "../composables/useTorii";
import { ouvrirPage } from "../composables/usePageWeb";
import { partagerJeu } from "../lib/partage";
import { useScrollLock } from "../composables/useScrollLock";
import { useFocusTrap } from "../composables/useFocusTrap";
import { estHorsLauncher, platformName } from "../data/platforms";
import { libelleAvis, nombre, pageSteam, tonAvis } from "../lib/boutique";
import { installSource, launchSource, openInstallDir, steamAchievements, steamCurrentPlayers, uninstallGame } from "../lib/tauri";
import type { FriendLib, GameSource, SteamAchievements } from "../types";
import GameDetailAchievements from "./GameDetailAchievements.vue";
import GameDetailDlc from "./GameDetailDlc.vue";
import GameDetailNews from "./GameDetailNews.vue";
import PlatformIcon from "./PlatformIcon.vue";
import StoreSheetBlocs from "./StoreSheetBlocs.vue";
import StoreSheetConfig from "./StoreSheetConfig.vue";
import StoreSheetFacts from "./StoreSheetFacts.vue";
import StoreSheetMedia from "./StoreSheetMedia.vue";
import { etiquetteIntl, langueCourante, t } from "../i18n";
import { useImageCascade } from "../lib/images";
import { MODE_WEB } from "../lib/mode";

const { games, byId, ensureEnriched, refreshInfo, enrichingId, setFavorite, setXboxPurchased, markPlayed, launchOrInstall, removeManual, marquerDesinstalle, localiser } = useLibrary();
const { charger: chargerFiche, entree: entreeFiche } = useFichePossede();
const { friends, ensureLoaded, ownersOf } = useFriendsCommon();
const { openForTitle } = useStore();
const { connected: toriiConnected, isMuted, setMuted } = useTorii();
const { selectedGameId, closeGame, showStore, openEditGame, openGame, setFilter, clearCategories, toggleCategorie } = useUi();
const { idBibliotheque } = usePossession();
const { auGamePass } = useGamePassXbox();

/**
 * Ouvre le comparatif de prix de ce jeu **par-dessus** sa fiche, sans quitter la
 * bibliothèque : refermer la fiche prix ramène donc exactement là où on était.
 * (Avant, on basculait sur la section Boutique et le retour laissait l'utilisateur
 * sur la vitrine, loin de son jeu.)
 * Le jeu est retrouvé par son appid Steam quand on l'a (jeu Steam, ou relié à Steam
 * avec certitude), sinon par son titre exact.
 * Repli : si le jeu n'est pas trouvé tel quel, `openForTitle` bascule en recherche —
 * là il FAUT montrer la Boutique, puisque les résultats sont dans la vue de section.
 */
async function viewInStore() {
  const g = game.value;
  if (!g) return;
  const opened = await openForTitle(g.title, appIdSteam.value);
  if (!opened) {
    closeGame();
    showStore();
  }
}

const game = computed(() => byId(selectedGameId.value));

/**
 * Les catégories du jeu, sous son titre : celles du filtre « Catégories » de la bibliothèque
 * (tags Steam, ou déduits d'IGDB hors Steam), de la plus votée à la moins votée. Les 8
 * premières, le reste au clic sur « +N ».
 *
 * Un clic ramène à TA bibliothèque filtrée sur cette catégorie, comme un tag de la fiche
 * Boutique ouvre la Boutique sur la sienne. Pas sur le web : ce filtre n'y existe pas, une
 * catégorie cochée là ne pourrait plus se décocher.
 */
const CATEGORIES_VISIBLES = 8;
const toutesLesCategories = ref(false);
const categories = computed(() => game.value?.tags ?? []);
const categoriesAffichees = computed(() =>
  toutesLesCategories.value ? categories.value : categories.value.slice(0, CATEGORIES_VISIBLES),
);
watch(selectedGameId, () => (toutesLesCategories.value = false));
function voirCategorie(nom: string) {
  closeGame();
  setFilter("all");
  clearCategories();
  toggleCategorie(nom);
  window.scrollTo({ top: 0 });
}

// Fiche ouverte = la bibliothèque en dessous ne doit plus défiler (ni montrer sa barre).
useScrollLock(computed(() => !!game.value));

/**
 * Le panneau recouvre toute la page, la barre du haut restant par-dessus : le focus y entre
 * à l'ouverture et revient au bouton d'origine à la fermeture, sans y être enfermé. La page
 * cachée derrière, elle, sort de la tabulation (`inert`, `AppShell.vue`).
 */
const panneau = ref<HTMLElement | null>(null);
useFocusTrap(panneau, computed(() => !!game.value), { boucle: false });

const friendById = computed(() => new Map(friends.value.map((f) => [f.steamId, f])));

/**
 * Amis qui possèdent aussi ce jeu : ceux dont on a lu la bibliothèque (via Steam),
 * plus les membres de la famille qui sont des amis (utile quand leur biblio est privée,
 * la donnée famille connaît la possession quand même). Déboublonné par SteamID.
 */
const friendOwners = computed<FriendLib[]>(() => {
  if (!game.value) return [];
  const map = new Map<string, FriendLib>();
  for (const f of ownersOf(game.value)) map.set(f.steamId, f);
  for (const sid of game.value.familyOwners ?? []) {
    const f = friendById.value.get(sid);
    if (f) map.set(sid, f);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, etiquetteIntl.value));
});

/** Nombre de copies du jeu dans la famille Steam. */
const familyCopies = computed(() => game.value?.familyOwners?.length ?? 0);
/** Montrer l'info famille : jeu partagé, ou plusieurs copies détenues. */
const showFamily = computed(
  () => familyCopies.value >= 1 && (game.value?.familyShared || familyCopies.value >= 2),
);

// Charge (une fois, cache 6 h) les bibliothèques d'amis pour la section « qui l'a aussi ».
watch(
  selectedGameId,
  (id) => {
    if (id) void ensureLoaded();
  },
  { immediate: true },
);

const avatarFailed = ref(new Set<string>());
function ownerAvatar(f: FriendLib): string | null {
  return f.avatarUrl && !avatarFailed.value.has(f.avatarUrl) ? f.avatarUrl : null;
}
function onOwnerAvatarError(url: string) {
  avatarFailed.value = new Set(avatarFailed.value).add(url);
}
function ownerInitials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase();
}
function openFriendProfile(f: FriendLib) {
  ouvrirPage(`https://steamcommunity.com/profiles/${f.steamId}`);
}

/** Provenances jouables (jeu multi-plateforme) ; vide si mono-source. */
const sources = computed(() => game.value?.sources ?? []);
const multiSource = computed(() => sources.value.length > 1);
const launchMenuOpen = ref(false);

/** Bouton principal : lance (installé) ou installe (possédé non installé) ; ouvre le
 * choix si multi-source. */
function onPlay() {
  if (multiSource.value) {
    launchMenuOpen.value = !launchMenuOpen.value;
    uninstallMenuOpen.value = false; // les deux menus s'excluent
    return;
  }
  if (game.value) launchOrInstall(game.value);
}

/** Bascule le menu d'options (engrenage) ; ferme le menu « Jouer » s'il était ouvert. */
function toggleSettingsMenu() {
  uninstallMenuOpen.value = !uninstallMenuOpen.value;
  launchMenuOpen.value = false;
}
/** Action sur une provenance du menu multi-source : lancer si installée, sinon installer. */
function playFrom(s: GameSource) {
  if (!game.value) return;
  if (s.installed) {
    markPlayed(game.value.id);
    launchSource(s.platform, s.launchTarget, s.launchArgs);
  } else if (estHorsLauncher(s.platform)) {
    // Pas de launcher pour l'installer : on retrouve son exécutable.
    void localiser({ id: s.id ?? game.value.id, title: game.value.title });
  } else {
    installSource(s.platform, s.launchTarget);
  }
  launchMenuOpen.value = false;
}

/** Épingle/retire le jeu affiché des favoris. */
/** Ce qu'on sait d'un jeu Xbox qui n'est pas dit acheté ; vide pour tous les autres. */
const accesXbox = computed(() => {
  const g = game.value;
  if (!g?.xboxAccess) return "";
  if (auGamePass(g)) return t("bibliotheque.xbox.auGamePass");
  return g.lastPlayedAt ? t("bibliotheque.xbox.dejaJoue") : t("bibliotheque.xbox.parXbox");
});
function marquerAchatXbox(achete: boolean) {
  if (game.value) void setXboxPurchased(game.value.id, achete);
}

function toggleFavorite() {
  if (game.value) setFavorite(game.value.id, !game.value.favorite);
}

// Menu d'options (engrenage) : ouvert seulement pour un jeu installé.
const uninstallMenuOpen = ref(false);
const uninstalling = ref(false);

/** Ouvre l'explorateur au dossier d'installation du jeu (si connu). */
function onOpenFolder() {
  if (game.value?.installDir) openInstallDir(game.value.installDir);
  uninstallMenuOpen.value = false;
}
/** Redemande description, visuels et captures en ignorant les caches. */
function onRefreshInfo() {
  if (game.value) void refreshInfo(game.value.id);
  uninstallMenuOpen.value = false;
}

/** Ce jeu est-il tenu à l'écart de ce que voient les amis ? */
const gameMuted = computed(() => !!game.value && isMuted(game.value.id));

/**
 * Empêche (ou rétablit) la diffusion de ce jeu aux amis. Sa place est ici autant que
 * dans le clic droit : c'est sur la fiche qu'on se dit « celui-là, je le garde pour moi ».
 */
async function onToggleMuted() {
  const g = game.value;
  if (!g) return;
  await setMuted(g.id, !gameMuted.value);
  uninstallMenuOpen.value = false;
}

/** Un jeu que Torii est seul à connaître (ajouté à la main ou repéré hors launcher) : pas
 *  de launcher pour le désinstaller, on le dit désinstallé ou on l'oublie ; et sa fiche se
 *  corrige à la main. */
const isManual = computed(() =>
  estHorsLauncher(game.value?.platform),
);

/** Un jeu hors launcher non installé : le bouton principal lui retrouve son exécutable. */
const aLocaliser = computed(() => !!game.value && isManual.value && !game.value.installed && !multiSource.value);

/** « Marquer comme désinstallé » : le jeu reste, non installé. */
async function onMarkUninstalled() {
  const g = game.value;
  if (!g) return;
  await marquerDesinstalle(g.id);
  uninstallMenuOpen.value = false;
}

/** « Localiser le jeu… », depuis le menu d'options (un jeu déplacé, encore installé ou non). */
async function onLocate() {
  const g = game.value;
  uninstallMenuOpen.value = false;
  if (g) await localiser(g);
}

/** Édite les informations saisies à la main (titre, exécutable, dossier, jaquette). */
function onEdit() {
  if (game.value) openEditGame(game.value.id);
  uninstallMenuOpen.value = false;
}

/** Le bouton rouge : désinstaller par le launcher ; pour un jeu hors launcher, l'oublier (un
 *  jeu détecté rejoint les refusés, cf. Réglages) ou le retirer (ajouté à la main). */
const retirerLibelle = computed(() => {
  const plateforme = game.value?.platform;
  if (plateforme === "detected") return t("bibliotheque.menu.oublier");
  if (plateforme === "manual") return t("bibliotheque.menu.retirer");
  return t("bibliotheque.menu.desinstaller");
});

/** Retire un jeu manuel de la bibliothèque et referme sa fiche. */
async function onRemoveManual() {
  const g = game.value;
  if (!g) return;
  uninstalling.value = true;
  try {
    await removeManual(g.id);
    uninstallMenuOpen.value = false;
    closeGame();
  } finally {
    uninstalling.value = false;
  }
}

async function onUninstall() {
  if (!game.value) return;
  uninstalling.value = true;
  try {
    await uninstallGame(game.value);
    // Le launcher prend le relais (confirmation + suppression). On referme le menu ;
    // l'état « installé » se met à jour à la prochaine resynchronisation.
    uninstallMenuOpen.value = false;
  } finally {
    uninstalling.value = false;
  }
}

/** Charge les métadonnées (description, captures…) à l'ouverture d'une fiche. */
watch(
  selectedGameId,
  (id) => {
    if (id) ensureEnriched(id);
  },
  { immediate: true },
);

/** Métadonnées en cours de récupération pour la fiche affichée. */
const loadingMeta = computed(
  () => !!game.value && enrichingId.value === game.value.id,
);

function hideBrokenCover(e: Event) {
  (e.target as HTMLElement).style.display = "none";
}

/**
 * Appid Steam du jeu affiché (jeu Steam direct, ou source Steam d'un jeu fusionné
 * multi-plateforme). `null` si aucune provenance Steam → ni succès, ni contenus possédés.
 */
const steamAppid = computed<string | null>(() => {
  const g = game.value;
  if (!g) return null;
  if (g.platform === "steam") {
    return g.launchTarget ?? (g.id.startsWith("steam:") ? g.id.slice(6) : null);
  }
  return g.sources?.find((s) => s.platform === "steam")?.launchTarget ?? null;
});

/**
 * Ce que Steam dit du jeu — pour un jeu Steam, mais aussi pour un jeu acheté ailleurs
 * quand le lien est sûr (Control sur Epic). Chaque bloc de la fiche n'apparaît que si sa
 * donnée existe : un jeu Riot n'a que ce qu'IGDB et le launcher en savent, et sa fiche
 * raccourcit d'autant, sans case vide.
 */
watch(
  selectedGameId,
  (id) => {
    if (id && game.value) void chargerFiche(game.value, steamAppid.value);
  },
  { immediate: true },
);
const fiche = computed(() => entreeFiche(game.value?.id).fiche);
/**
 * Ce que Steam et IGDB disent du jeu n'est pas encore arrivé. Sur le web, où rien n'est gardé sur
 * place, c'est presque toute la fiche : sans ce signal, elle paraît vide le temps de la réponse.
 */
const enChargement = computed(() => loadingMeta.value || entreeFiche(game.value?.id).etat === "chargement");
const steam = computed(() => fiche.value?.steam ?? null);
/** L'appid de la page Steam du jeu, s'il en a une sûre. */
const appIdSteam = computed(() => fiche.value?.appId ?? (steamAppid.value ? Number(steamAppid.value) : null));

/**
 * Le visuel de la bannière. Sur le web, le serveur ne connaît que la jaquette : on prend ceux de
 * Steam quand le jeu y est relié, et chacun peut manquer (les jeux récents n'ont plus d'adresse
 * prévisible), d'où la première capture puis la jaquette.
 */
const visuelsWeb = computed(() => {
  if (!MODE_WEB) return [];
  const appId = appIdSteam.value;
  const steamApps = "https://cdn.cloudflare.steamstatic.com/steam/apps";
  return [
    appId ? `${steamApps}/${appId}/library_hero.jpg` : null,
    appId ? `${steamApps}/${appId}/header.jpg` : null,
    steam.value?.captures[0]?.grande,
    game.value?.coverUrl,
  ];
});
const { src: bannerSrc, onError: onBannerError } = useImageCascade(() => [game.value?.heroUrl, game.value?.heroAlt, ...visuelsWeb.value]);

/** Tous les launchers du jeu sur le web, où il n'y a rien à lancer ; le principal ailleurs. */
const plateformes = computed(() => {
  if (!game.value) return [];
  return MODE_WEB && sources.value.length ? [...new Set(sources.value.map((s) => s.platform))] : [game.value.platform];
});

/**
 * Sur le web, aucun jeu n'a de temps de jeu : l'option n'est sans doute pas activée sur le PC. On
 * regarde toute la bibliothèque : un jeu Riot sans temps de jeu ne veut rien dire à lui seul.
 */
const sansTempsDeJeu = computed(() => MODE_WEB && !games.value.some((g) => g.hoursPlayed != null || g.lastPlayedAt));

/**
 * Une démo mène à son jeu complet : à sa carte s'il est déjà dans la bibliothèque,
 * sinon à sa fiche Boutique (l'acheter, le suivre), ouverte par-dessus celle-ci comme
 * « Voir dans la boutique ».
 */
const jeuComplet = computed(() => fiche.value?.steam?.jeuComplet ?? null);
const idJeuComplet = computed(() =>
  jeuComplet.value ? idBibliotheque(jeuComplet.value.titre, jeuComplet.value.appId) : null,
);
async function voirJeuComplet() {
  const j = jeuComplet.value;
  if (!j) return;
  if (idJeuComplet.value) {
    openGame(idJeuComplet.value);
    return;
  }
  const opened = await openForTitle(j.titre, j.appId);
  if (!opened) {
    closeGame();
    showStore();
  }
}
function ouvrirSteam() {
  if (appIdSteam.value) ouvrirPage(pageSteam(appIdSteam.value));
}

/** Médias : ceux de Steam (bandes-annonces avec le son, toutes les captures), sinon les captures connues. */
const captures = computed(() =>
  steam.value?.captures.length
    ? steam.value.captures
    : (game.value?.screenshots ?? []).map((s) => ({ mini: s, grande: s })),
);
const bandesAnnonces = computed(() => steam.value?.bandesAnnonces ?? []);

/** Visionneuse plein écran des captures (index dans `captures`, sinon fermée). */
const shots = computed(() => captures.value.map((c) => c.grande));
const zoomIndex = ref<number | null>(null);
const zoomedShot = computed(() => (zoomIndex.value != null ? shots.value[zoomIndex.value] ?? null : null));
function openShot(i: number) {
  zoomIndex.value = i;
}
function closeShot() {
  zoomIndex.value = null;
}
function stepShot(delta: number) {
  const n = shots.value.length;
  if (zoomIndex.value == null || n === 0) return;
  zoomIndex.value = (zoomIndex.value + delta + n) % n;
}

// Réinitialise la visionneuse et le menu de lancement quand on change de jeu, et repart du haut.
watch(selectedGameId, () => {
  zoomIndex.value = null;
  launchMenuOpen.value = false;
  uninstallMenuOpen.value = false;
  if (panneau.value) panneau.value.scrollTop = 0;
});

/**
 * Description : celle d'une source sûre dans la langue de l'interface (Steam, GOG, Epic),
 * sinon le résumé Steam d'un jeu relié à Steam, sinon celle d'IGDB — signalée quand elle
 * reste en anglais dans une interface qui ne l'est pas.
 */
const description = computed(() => {
  const g = game.value;
  if (!g) return null;
  if (g.description && g.descriptionSource === "locale") return { texte: g.description, anglais: false };
  if (steam.value?.resume) return { texte: steam.value.resume, anglais: false };
  if (!g.description) return null;
  // Sur le web, le descriptif vient toujours d'IGDB (`enrich_game`).
  return { texte: g.description, anglais: (g.descriptionSource === "igdb" || MODE_WEB) && langueCourante.value !== "en" };
});

/** Vrais succès Steam (rareté comprise) récupérés à l'ouverture de la fiche. */
const steamAch = ref<SteamAchievements | null>(null);
const loadingAch = ref(false);

/** Joueurs en ce moment sur le jeu Steam (API publique), affiché dans la stat-card. */
const currentPlayers = ref<number | null>(null);
const playersLabel = computed(() =>
  currentPlayers.value != null ? currentPlayers.value.toLocaleString(etiquetteIntl.value) : null,
);
const achPct = computed(() => {
  const a = steamAch.value;
  return a && a.total > 0 ? Math.round((a.unlocked / a.total) * 100) : 0;
});

/** « 20 octobre », ou « 20 oct. 2025 » pour une autre année. */
function dateCourte(s: number): string {
  const d = new Date(s * 1000);
  const memeAnnee = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(etiquetteIntl.value, {
    day: "numeric",
    month: memeAnnee ? "long" : "short",
    year: memeAnnee ? undefined : "numeric",
  }).format(d);
}
const taille = (n: number) => t("fiche.stats.tailleGo", { n: nombre(n) });

/** Sous le titre : ton rapport au jeu, en cases. Une case sans donnée n'existe pas. */
const bandeau = computed(() => {
  const g = game.value;
  if (!g) return [];
  const cases: { cle: string; titre: string; valeur: string; detail?: string }[] = [];
  if (g.hoursPlayed != null) {
    cases.push({
      cle: "temps",
      titre: t("fiche.bandeau.tempsDeJeu"),
      valeur: `${nombre(g.hoursPlayed)} ${t("fiche.stats.heures")}`,
      detail: t("fiche.bandeau.selon", { plateforme: platformName(g.platform) }),
    });
  }
  if (g.lastPlayedAt) {
    cases.push({ cle: "session", titre: t("fiche.bandeau.derniereSession"), valeur: dateCourte(g.lastPlayedAt), detail: g.lastPlayed });
  }
  if (g.sizeGb) {
    cases.push({
      cle: "taille",
      titre: g.installed ? t("fiche.bandeau.installe") : t("fiche.bandeau.aInstaller"),
      valeur: taille(g.sizeGb),
      detail: g.installed ? t("fiche.bandeau.surDisque") : t("fiche.bandeau.aTelecharger"),
    });
  }
  return cases;
});

/** Le grand chiffre de la carte de droite : le temps de jeu, sinon la dernière session, sinon la taille. */
const grandChiffre = computed(() => {
  const g = game.value;
  if (!g) return null;
  if (g.hoursPlayed != null) {
    return {
      valeur: nombre(g.hoursPlayed),
      unite: t("fiche.stats.heures"),
      libelle: `${t("fiche.bandeau.tempsDeJeu")} · ${t("fiche.bandeau.selon", { plateforme: platformName(g.platform) })}`,
    };
  }
  if (g.lastPlayedAt) {
    // « 27 sept. » : en grand, le mois entier passerait sur deux lignes.
    const d = new Date(g.lastPlayedAt * 1000);
    const memeAnnee = d.getFullYear() === new Date().getFullYear();
    const valeur = new Intl.DateTimeFormat(etiquetteIntl.value, {
      day: "numeric",
      month: "short",
      year: memeAnnee ? undefined : "numeric",
    }).format(d);
    return { valeur, unite: "", libelle: t("fiche.bandeau.derniereSession"), texte: true };
  }
  if (g.sizeGb) {
    return {
      valeur: nombre(g.sizeGb),
      unite: t("fiche.stats.go"),
      libelle: g.installed ? t("fiche.stats.surDisque") : t("fiche.stats.tailleJeu"),
    };
  }
  return null;
});

/** Note Metacritic : même code couleur que la Boutique. */
const tonNote = (score: number) => (score >= 75 ? "pos" : score >= 50 ? "mixte" : "neg");
const aDesNotes = computed(() => !!steam.value && !!(steam.value.reviewScore || steam.value.metacritic || steam.value.classification));

const liens = computed(() => {
  // Tous s'ouvrent dans Torii (page web intégrée), site officiel compris.
  const out: { cle: string; libelle: string; url: string }[] = [];
  const appId = appIdSteam.value;
  if (appId) out.push({ cle: "steam", libelle: t("fiche.liens.pageSteam"), url: pageSteam(appId) });
  if (steam.value?.site) out.push({ cle: "site", libelle: t("fiche.liens.site"), url: steam.value.site });
  if (appId) out.push({ cle: "communaute", libelle: t("fiche.liens.communaute"), url: `https://steamcommunity.com/app/${appId}` });
  return out;
});

// Charge les succès Steam à l'ouverture d'une fiche (anti-course par id).
watch(
  selectedGameId,
  async (id) => {
    steamAch.value = null;
    loadingAch.value = false;
    currentPlayers.value = null;
    const appid = steamAppid.value;
    if (!id || !appid) return;
    // Sur le web, pas de succès : leur lecture passe par le cookie Steam, qui reste sur le PC.
    loadingAch.value = !MODE_WEB;
    // Joueurs en ce moment (rapide, public) en parallèle des succès (anti-course par id).
    void steamCurrentPlayers(appid).then((n) => {
      if (selectedGameId.value === id) currentPlayers.value = n;
    });
    const res = MODE_WEB ? null : await steamAchievements(appid).catch(() => null);
    if (selectedGameId.value === id) steamAch.value = res;
    loadingAch.value = false;
  },
  { immediate: true },
);

/**
 * La visionneuse capte ses touches. Échap pour fermer la FICHE, lui, est géré par
 * `useRaccourcis`, qui sait quelle surcouche est au-dessus : ici, il refermait aussi la
 * fiche quand la fiche Boutique ou la modale d'édition était ouverte par-dessus.
 * ⚠️ `preventDefault` : c'est ce qui dit à `useRaccourcis` que la touche a déjà servi.
 */
function onKey(e: KeyboardEvent) {
  if (zoomIndex.value == null || e.altKey) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeShot();
  } else if (e.key === "ArrowRight") stepShot(1);
  else if (e.key === "ArrowLeft") stepShot(-1);
}
onMounted(() => document.addEventListener("keydown", onKey));
onBeforeUnmount(() => document.removeEventListener("keydown", onKey));
// Le bouton retour de la souris referme la visionneuse avant de quitter la fiche.
useModaleDeNavigation({ ouverte: () => zoomIndex.value != null, fermer: closeShot });

/**
 * Le bouton retour mène à l'étape précédente de l'historique, et dit laquelle : la
 * vitrine, la fiche Boutique d'où l'on vient, la bibliothèque d'un ami… Sans historique
 * (fiche ouverte au démarrage), il referme simplement la fiche.
 */
const { reculer, avancer, peutAvancer, libellePrecedent, libelleSuivant, fermer } = useNavigation();
function retour() {
  if (!reculer()) fermer("jeu");
}
</script>

<template>
  <div
    ref="panneau"
    class="detail"
    data-defilement="jeu"
    :class="{ open: !!game }"
    role="region"
    tabindex="-1"
    :aria-label="game ? game.title : t('fiche.fiche')"
  >
    <template v-if="game">
      <div class="detail-banner" :class="{ riche: bandeau.length || aDesNotes || (steamAch && steamAch.total) }">
        <div class="detail-banner-art" :style="{ background: game.cover }" />
        <img v-if="bannerSrc" :key="bannerSrc" class="detail-banner-img" :src="bannerSrc" alt="" @error="onBannerError" />
        <div class="detail-banner-scrim" />
        <div class="detail-nav">
          <button class="detail-back" :title="avecRaccourci(t('bibliotheque.barre.precedent'), t('reglages.raccourcis.touches.alt'), '←')" @click="retour">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 6l-6 6 6 6" /></svg>
            <span class="detail-back-label">{{ libellePrecedent ?? t("fiche.retour") }}</span>
          </button>
          <button
            v-if="peutAvancer"
            class="detail-forward"
            :title="avecRaccourci(t('bibliotheque.barre.suivantVers', { lieu: libelleSuivant ?? '' }), t('reglages.raccourcis.touches.alt'), '→')"
            :aria-label="t('bibliotheque.barre.suivantVers', { lieu: libelleSuivant ?? '' })"
            @click="avancer()"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
        <div class="detail-header" :class="{ 'avec-bandeau': bandeau.length || (steamAch && steamAch.total) }">
          <div class="detail-title-wrap">
            <span v-for="p in plateformes" :key="p" class="detail-plat"><PlatformIcon :platform="p" />{{ platformName(p) }}</span>
            <h1 class="detail-title">{{ game.title }}</h1>
            <button v-if="jeuComplet" class="demo-de" @click.stop="voirJeuComplet">
              <span>{{ t("fiche.demo.de", { titre: jeuComplet.titre }) }}</span>
              <span class="demo-de-lien">{{ idJeuComplet ? t("fiche.demo.ouvrirJeu") : t("fiche.demo.voirJeu") }} →</span>
            </button>
            <div v-if="categories.length" class="detail-cats" role="group" :aria-label="t('fiche.categories.titre')">
              <template v-if="!MODE_WEB">
                <button
                  v-for="nom in categoriesAffichees"
                  :key="nom"
                  class="detail-cat"
                  :title="t('fiche.categories.voir', { nom })"
                  @click.stop="voirCategorie(nom)"
                >{{ nom }}</button>
              </template>
              <span v-for="nom in MODE_WEB ? categoriesAffichees : []" :key="nom" class="detail-cat fixe">{{ nom }}</span>
              <button
                v-if="categories.length > CATEGORIES_VISIBLES"
                class="detail-cat plus"
                :aria-expanded="toutesLesCategories"
                @click.stop="toutesLesCategories = !toutesLesCategories"
              >{{ toutesLesCategories ? t("fiche.categories.moins") : t("fiche.categories.plus", { n: categories.length - CATEGORIES_VISIBLES }) }}</button>
            </div>
            <!-- Ce qu'on sait d'un jeu Xbox. Acheté, c'est l'interrupteur plus bas qui le dit ; sur le
                 web, où il n'existe pas, cette étiquette. -->
            <div v-if="accesXbox || (MODE_WEB && game.xboxPurchased)" class="acces-xbox">
              <span v-if="accesXbox" class="etat" :class="{ catalogue: auGamePass(game) }">{{ accesXbox }}</span>
              <span v-else class="etat achat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                {{ t("bibliotheque.xbox.achete") }}
              </span>
            </div>
          </div>
          <div class="detail-actions">
            <!-- Sur le web, rien à lancer ni à installer : l'action de la fiche, c'est de voir les prix. -->
            <button v-if="MODE_WEB" class="btn-play big" @click.stop="viewInStore">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.5 13.3 12.8 21a1.5 1.5 0 0 1-2.1 0l-7-7a1.4 1.4 0 0 1-.4-1V4.6A1.5 1.5 0 0 1 4.6 3h8.4a1.4 1.4 0 0 1 1 .4l6.5 6.5a2 2 0 0 1 0 2.8Z" /><circle cx="7.8" cy="7.8" r="1.4" fill="currentColor" stroke="none" /></svg>
              {{ t("web.fiche.voirPrix") }}
            </button>
            <div v-else class="play-wrap">
              <button class="btn-play big" @click.stop="onPlay">
                <svg v-if="game.installed" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                <svg v-else-if="aLocaliser" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="6.5" /><path d="M20.5 20.5 16 16" /></svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M5 21h14" /></svg>
                {{ game.installed ? t("bibliotheque.jouer") : aLocaliser ? t("bibliotheque.localiser.bouton") : t("bibliotheque.installer") }}
                <svg v-if="multiSource" class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <div v-if="multiSource && launchMenuOpen" class="launch-menu" @click.stop>
                <div class="launch-menu-label">{{ game.installed ? t("fiche.jouerDepuis") : t("fiche.installerDepuis") }}</div>
                <button
                  v-for="s in sources"
                  :key="s.platform + (s.launchTarget ?? '')"
                  class="launch-opt"
                  @click="playFrom(s)"
                >
                  <PlatformIcon :platform="s.platform" />
                  <span class="launch-opt-name">{{ platformName(s.platform) }}</span>
                  <span class="launch-opt-tag" :class="s.installed ? 'on' : ''">{{ s.installed ? t("bibliotheque.installe") : t("bibliotheque.nonInstalle") }}</span>
                </button>
              </div>
            </div>
            <button
              v-if="!MODE_WEB"
              class="btn-ghost solid"
              :class="{ 'fav-on': game.favorite }"
              :title="game.favorite ? t('bibliotheque.carte.retirerFavoris') : t('bibliotheque.carte.ajouterFavoris')"
              :aria-pressed="game.favorite"
              @click.stop="toggleFavorite"
            >
              <svg viewBox="0 0 24 24" :fill="game.favorite ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2"><path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.7.9 5.1L12 16.9l-4.6 2.4.9-5.1L4.5 10l5.2-.8z" /></svg>
            </button>
            <button v-if="!MODE_WEB" class="btn-ghost solid" :title="t('fiche.voirBoutique')" :aria-label="t('fiche.voirBoutique')" @click.stop="viewInStore">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.5 13.3 12.8 21a1.5 1.5 0 0 1-2.1 0l-7-7a1.4 1.4 0 0 1-.4-1V4.6A1.5 1.5 0 0 1 4.6 3h8.4a1.4 1.4 0 0 1 1 .4l6.5 6.5a2 2 0 0 1 0 2.8Z" /><circle cx="7.8" cy="7.8" r="1.4" fill="currentColor" stroke="none" /></svg>
            </button>
            <button
              class="btn-ghost solid"
              :title="t('commun.partage.aideJeu')"
              :aria-label="t('commun.partage.aideJeu')"
              @click.stop="partagerJeu({ appId: appIdSteam, id: game.id, titre: game.title })"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" /></svg>
            </button>
            <!-- Visible pour tous les jeux : « Actualiser les infos » concerne aussi les
                 jeux non installés. Les options d'installation restent réservées aux autres. -->
            <div v-if="!MODE_WEB" class="settings-wrap">
              <button
                class="btn-ghost solid"
                :title="t('fiche.options')"
                aria-haspopup="true"
                :aria-expanded="uninstallMenuOpen"
                @click.stop="toggleSettingsMenu"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.5-2.3 1a7 7 0 0 0-1.7-1L14.5 2h-5l-.4 2.5a7 7 0 0 0-1.7 1l-2.3-1-2 3.5 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.5 2.3-1a7 7 0 0 0 1.7 1l.4 2.5h5l.4-2.5a7 7 0 0 0 1.7-1l2.3 1 2-3.5-2-1.5a7 7 0 0 0 .1-1Z" /></svg>
              </button>
              <div v-if="uninstallMenuOpen" class="settings-menu" @click.stop>
                <div class="settings-menu-label">{{ t("fiche.optionsTitre") }}</div>
                <button v-if="game.installDir" class="settings-opt" @click="onOpenFolder">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg>
                  <span>{{ t("bibliotheque.menu.ouvrirEmplacement") }}</span>
                </button>
                <button class="settings-opt" :disabled="loadingMeta" @click="onRefreshInfo">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 0 0-14.7-4.3L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8 8 0 0 0 14.7 4.3L21 15" /><path d="M21 20v-5h-5" /></svg>
                  <span>{{ t("fiche.actualiserInfos") }}</span>
                </button>
                <button v-if="toriiConnected" class="settings-opt" @click="onToggleMuted">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l18 18" /><path d="M10.6 10.7a2 2 0 0 0 2.8 2.8" /><path d="M9.4 5.2A9.3 9.3 0 0 1 12 5c5 0 9 4.5 9 7a12 12 0 0 1-2.2 3M6.1 6.2A12.7 12.7 0 0 0 3 12c0 2.5 4 7 9 7a9.4 9.4 0 0 0 3.6-.7" /></svg>
                  <span>{{ gameMuted ? t("bibliotheque.menu.diffuser") : t("bibliotheque.menu.nePasDiffuser") }}</span>
                </button>
                <button v-if="isManual" class="settings-opt" @click="onEdit">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17Z" /><path d="M14.5 7.5 16.5 9.5" /></svg>
                  <span>{{ t("bibliotheque.menu.modifier") }}</span>
                </button>
                <button v-if="isManual" class="settings-opt" @click="onLocate">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="6.5" /><path d="M20.5 20.5 16 16" /></svg>
                  <span>{{ t("bibliotheque.localiser.bouton") }}</span>
                </button>
                <button v-if="isManual && game.installed" class="settings-opt" @click="onMarkUninstalled">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M5 21h14" /><path d="M4 4l16 16" /></svg>
                  <span>{{ t("bibliotheque.menu.marquerDesinstalle") }}</span>
                </button>
                <button
                  v-if="game.installed || isManual"
                  class="settings-opt danger"
                  :disabled="uninstalling"
                  @click="isManual ? onRemoveManual() : onUninstall()"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6M10 11v6M14 11v6" /></svg>
                  <span>
                    {{ uninstalling
                      ? (isManual ? t("fiche.retrait") : t("fiche.desinstallation"))
                      : retirerLibelle }}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <!-- Ton rapport au jeu, puis ce que Steam en dit. Rien de vide : une case sans
               donnée n'est pas dessinée. -->
          <div v-if="bandeau.length || (steamAch && steamAch.total)" class="detail-strip">
            <div v-for="c in bandeau" :key="c.cle" class="strip-cell">
              <span class="strip-titre">{{ c.titre }}</span>
              <span class="strip-valeur">{{ c.valeur }}</span>
              <span v-if="c.detail" class="strip-detail">{{ c.detail }}</span>
            </div>
            <div v-if="steamAch && steamAch.total" class="strip-cell large">
              <span class="strip-titre">{{ t("fiche.succes") }}</span>
              <span class="strip-valeur">{{ steamAch.unlocked }} / {{ steamAch.total }} <small>· {{ achPct }} %</small></span>
              <span class="strip-barre"><span :style="{ width: `${achPct}%` }" /></span>
            </div>
          </div>
          <div v-if="steam && aDesNotes" class="detail-badges">
            <button v-if="steam.reviewScore" class="badge" :title="t('boutique.produit.voirSur', { source: 'Steam' })" @click="ouvrirSteam">
              <span class="pastille" :class="tonAvis(steam.reviewScore)" />
              Steam · {{ libelleAvis(steam.reviewScore) }}<template v-if="steam.reviewPercent != null"> · {{ steam.reviewPercent }} %</template>
              <span v-if="steam.reviewCount" class="dim">({{ nombre(steam.reviewCount) }})</span>
            </button>
            <button
              v-if="steam.metacritic"
              class="badge"
              :disabled="!steam.metacriticUrl"
              :title="t('boutique.produit.voirSur', { source: 'Metacritic' })"
              @click="steam.metacriticUrl && ouvrirPage(steam.metacriticUrl)"
            >
              <b class="score" :class="tonNote(steam.metacritic)">{{ steam.metacritic }}</b>Metacritic
            </button>
            <span v-if="steam.classification" class="badge fixe">
              <b>{{ steam.classification.systeme }} {{ steam.classification.note }}</b>
            </span>
          </div>
        </div>
      </div>

      <div class="detail-body">
        <div class="detail-main">
          <!-- Microsoft ne dit pas si un jeu Xbox a été acheté : ça se règle ici, bien en vue. -->
          <button
            v-if="!MODE_WEB && (game.xboxAccess || game.xboxPurchased)"
            class="achat-xbox"
            :class="{ on: game.xboxPurchased }"
            role="switch"
            :aria-checked="!!game.xboxPurchased"
            :title="t('bibliotheque.xbox.acheteAide')"
            @click="marquerAchatXbox(!game.xboxPurchased)"
          >
            <PlatformIcon platform="xbox" />
            {{ t("bibliotheque.xbox.achete") }}
            <span class="switch petit" :class="{ on: game.xboxPurchased }"><span class="knob" /></span>
          </button>
          <div v-if="enChargement" class="detail-chargement" role="status">
            <span class="spin" aria-hidden="true" />{{ t("fiche.chargementDetails") }}
          </div>

          <!-- Les amis qui ont le jeu, tout de suite sous le bandeau : c'est souvent la première
               chose qu'on cherche en ouvrant la fiche d'un jeu multijoueur. -->
          <div v-if="friendOwners.length" class="detail-section amis">
            <h4>{{ t("fiche.amis") }} <span class="sec-count">{{ friendOwners.length }}</span></h4>
            <div class="owners-list">
              <button
                v-for="f in friendOwners"
                :key="f.steamId"
                class="owner"
                :title="t('fiche.voirProfil', { nom: f.name })"
                @click="openFriendProfile(f)"
              >
                <span class="owner-av">
                  <img v-if="ownerAvatar(f)" :src="ownerAvatar(f)!" alt="" loading="lazy" @error="onOwnerAvatarError(f.avatarUrl)" />
                  <span v-else class="owner-av-fb">{{ ownerInitials(f.name) }}</span>
                </span>
                <span class="owner-name">{{ f.name }}</span>
              </button>
            </div>
          </div>

          <StoreSheetMedia
            v-if="bandesAnnonces.length || captures.length"
            :key="`${game.id}-${steam ? 'steam' : 'base'}`"
            class="detail-section"
            :bandes-annonces="bandesAnnonces"
            :captures="captures"
            @agrandir="openShot"
            @steam="ouvrirSteam"
          />

          <!-- Ce qu'est le jeu avant ce qui s'y passe : « À propos » passe devant les actualités. -->
          <div v-if="description" class="detail-section">
            <div class="titre-ligne">
              <h4>{{ t("fiche.apropos") }}</h4>
              <span v-if="description.anglais" class="etiquette">{{ t("fiche.enAnglais") }}</span>
            </div>
            <p class="detail-desc" :lang="description.anglais ? 'en' : undefined">{{ description.texte }}</p>
            <StoreSheetBlocs v-if="steam" :key="game.id" :blocs="steam.description" />
          </div>

          <GameDetailNews
            v-if="fiche && fiche.actualites.length"
            class="detail-section"
            :actualites="fiche.actualites"
            :app-id="fiche.appId"
            :studio="game.developer"
          />

          <GameDetailAchievements
            v-if="loadingAch || (steamAch && steamAch.items.length)"
            class="detail-section"
            :succes="steamAch"
            :chargement="loadingAch"
          />

          <GameDetailDlc
            v-if="fiche && fiche.dlc.length"
            :key="`dlc-${fiche.appId}`"
            class="detail-section"
            :app-id="fiche.appId"
            :dlc="fiche.dlc"
            :possedes="fiche.dlcPossedes"
          />

          <StoreSheetFacts v-if="steam" class="detail-section" :steam="steam" :hors-steam="!steamAppid" />

          <StoreSheetConfig
            v-if="!game.installed && steam?.configuration"
            class="detail-section"
            :configuration="steam.configuration"
          />

        </div>

        <aside class="detail-aside">
          <div v-if="!MODE_WEB || grandChiffre || game.lastPlayed || playersLabel || game.developer || game.year || game.genre" class="stat-card">
            <template v-if="grandChiffre">
              <div class="stat-play" :class="{ texte: 'texte' in grandChiffre }">{{ grandChiffre.valeur }}<span v-if="grandChiffre.unite"> {{ grandChiffre.unite }}</span></div>
              <div class="stat-label">{{ grandChiffre.libelle }}</div>
            </template>
            <div class="stat-rows" :class="{ seules: !grandChiffre }">
              <div v-if="!MODE_WEB" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /></svg>{{ t("fiche.stats.statut") }}</span><span class="v">{{ game.installed ? t("bibliotheque.installe") : t("bibliotheque.nonInstalle") }}</span></div>
              <div v-if="game.lastPlayed" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>{{ t("fiche.stats.derniereSession") }}</span><span class="v">{{ game.lastPlayed }}</span></div>
              <div v-if="playersLabel" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 6a3 3 0 0 1 0 5.6M17.5 19a5.5 5.5 0 0 0-2.5-4.3" /></svg>{{ t("fiche.stats.enCeMoment") }}</span><span class="v">{{ playersLabel }}</span></div>
              <div v-if="game.developer" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h10" /></svg>{{ t("fiche.stats.developpeur") }}</span><span class="v">{{ game.developer }}</span></div>
              <div v-if="game.year" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M8 2v4M16 2v4M3 10h18" /></svg>{{ t("fiche.stats.sortie") }}</span><span class="v">{{ game.year }}</span></div>
              <div v-if="game.genre" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h18M3 6h18M3 18h18" /></svg>{{ t("fiche.stats.genre") }}</span><span class="v">{{ game.genre }}</span></div>
              <div v-if="game.sizeGb" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /></svg>{{ t("fiche.stats.taille") }}</span><span class="v">{{ taille(game.sizeGb) }}</span></div>
              <div v-if="showFamily" class="stat-row"><span class="k"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 6a3 3 0 0 1 0 5.6M17.5 19a5.5 5.5 0 0 0-2.5-4.3" /></svg>{{ t("fiche.stats.familleSteam") }}</span><span class="v">{{ t("fiche.stats.copies", { n: familyCopies }) }}</span></div>
            </div>
          </div>

          <p v-if="sansTempsDeJeu" class="sans-temps">{{ t("web.fiche.sansTempsDeJeu") }}</p>

          <div v-if="liens.length" class="liens-card">
            <span class="liens-titre">{{ t("fiche.liens.titre") }}</span>
            <button v-for="l in liens" :key="l.cle" class="lien" @click="ouvrirPage(l.url)">{{ l.libelle }}</button>
          </div>
        </aside>
      </div>

      <div v-if="zoomedShot" class="lightbox" @click.self="closeShot">
        <button class="lb-close" :aria-label="t('commun.fermer')" @click="closeShot">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <button
          v-if="shots.length > 1"
          class="lb-nav prev"
          :aria-label="t('fiche.capturePrecedente')"
          @click.stop="stepShot(-1)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <img class="lb-img" :src="zoomedShot" alt="" @error="hideBrokenCover" />
        <button
          v-if="shots.length > 1"
          class="lb-nav next"
          :aria-label="t('fiche.captureSuivante')"
          @click.stop="stepShot(1)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <div v-if="shots.length > 1" class="lb-count">{{ (zoomIndex ?? 0) + 1 }} / {{ shots.length }}</div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Toute la fenêtre, barre du bas exceptée : la fiche est un écran de l'application, pas une
   fenêtre posée par-dessus. La barre du haut, en verre, reste par-dessus la bannière. */
.detail {
  position: fixed; inset: 0 0 var(--barre-mobile) 0; z-index: 100; background: var(--bg); overflow-y: auto; overscroll-behavior: contain;
  opacity: 0; visibility: hidden; transition: opacity 0.28s;
}
.detail.open { opacity: 1; visibility: visible; }
.detail-banner { position: relative; height: 46vh; min-height: 340px; overflow: hidden; }
.detail-banner-art { position: absolute; inset: 0; }
.detail-banner-img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 22%; display: block;
}
.detail-banner-art::after {
  content: ""; position: absolute; inset: 0;
  background: repeating-linear-gradient(115deg, rgba(255, 255, 255, 0.04) 0 2px, transparent 2px 11px);
  mix-blend-mode: overlay;
}
.detail-banner-scrim {
  position: absolute; inset: 0;
  background: linear-gradient(0deg, var(--bg) 1%, rgba(10, 7, 16, 0.2) 45%, rgba(10, 7, 16, 0.5) 100%);
}
:root[data-theme="light"] .detail-banner-scrim {
  background: linear-gradient(0deg, var(--bg) 1%, rgba(255, 255, 255, 0.1) 50%, transparent 100%);
}
/* Sous la barre du haut, qui passe par-dessus la bannière (`--hauteur-barre-fiche`, style.css). */
.detail-nav {
  position: absolute; top: calc(var(--hauteur-barre-fiche) + 22px); left: 24px; z-index: 5; display: flex; gap: 8px; max-width: calc(100% - 48px);
}
.detail-back, .detail-forward {
  display: inline-flex; align-items: center; gap: 8px; min-width: 0;
  padding: 9px 16px 9px 12px; border-radius: 11px; border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(12, 8, 18, 0.5); backdrop-filter: blur(8px); color: #fff; font-weight: 600; font-size: 13.5px;
}
.detail-forward { padding: 9px 10px; flex: none; }
:root[data-theme="light"] :is(.detail-back, .detail-forward) { color: var(--text); border-color: var(--border); background: rgba(255, 255, 255, 0.6); }
.detail-back svg, .detail-forward svg { width: 17px; height: 17px; flex: none; }
/* Le libellé est le nom de l'étape précédente : parfois un long titre de jeu. */
.detail-back-label { max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Bannière plus haute quand le bandeau et les notes s'ajoutent sous le titre. */
.detail-banner.riche { height: 56vh; min-height: 460px; }
/* En grille : le titre en haut, puis le bandeau, les boutons à sa droite et centrés sur
   lui. Plus haut, à côté du titre, ils flottaient au-dessus de la ligne des stats. Dans
   une fenêtre étroite, c'est le bandeau qui passe sur deux lignes, pas les boutons qui
   remontent. Sans bandeau (rien à dire), les boutons restent à côté du titre. */
.detail-header {
  position: absolute; bottom: 0; left: 0; right: 0; padding: 0 56px 22px;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 20px; row-gap: 14px; align-items: end;
}
.detail-title-wrap { grid-column: 1; min-width: 0; }
.detail-header.avec-bandeau .detail-title-wrap { grid-column: 1 / -1; }
.detail-header.avec-bandeau .detail-actions { grid-row: 2; align-self: center; padding-bottom: 0; }

/* Posée sur l'image du jeu, comme le bandeau : toujours clair sur sombre. */
.acces-xbox { display: flex; margin-top: 12px; }
.acces-xbox .etat {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 9px; font-size: 12.5px;
  font-weight: 600; white-space: nowrap; color: #fff; background: rgba(12, 8, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.16);
}
.acces-xbox .etat.catalogue { background: var(--game-pass); border-color: transparent; }
.acces-xbox .etat.achat svg { width: 14px; height: 14px; color: #56d6a6; }

/* Bandeau et notes : toujours clair sur sombre, ils sont posés sur l'image du jeu. */
/* Aussi large que ses cases : deux cases étirées sur tout l'écran flottaient dans le vide. */
.detail-strip {
  grid-column: 1; justify-self: start; max-width: 100%;
  display: flex; flex-wrap: wrap; row-gap: 12px; padding: 12px 6px; border-radius: 14px;
  background: rgba(12, 8, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.12); backdrop-filter: blur(10px);
}
.strip-cell { flex: 0 1 auto; min-width: 140px; display: flex; flex-direction: column; gap: 3px; padding: 0 24px 0 18px; }
.strip-cell + .strip-cell { border-left: 1px solid rgba(255, 255, 255, 0.1); }
.strip-cell.large { min-width: 200px; gap: 6px; }
.strip-titre { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: rgba(255, 255, 255, 0.6); font-weight: 700; }
.strip-valeur { font-size: 16px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
.strip-valeur small { font-size: 12px; font-weight: 500; color: rgba(255, 255, 255, 0.6); }
.strip-detail { font-size: 12px; color: rgba(255, 255, 255, 0.6); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.strip-barre { height: 6px; border-radius: 99px; background: rgba(255, 255, 255, 0.18); overflow: hidden; }
.strip-barre span { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--accent), #ffb08a); }
.detail-badges { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; }
.badge {
  display: inline-flex; align-items: center; gap: 7px; padding: 6px 11px; border-radius: 9px; font-size: 12.5px;
  background: rgba(12, 8, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.16); color: #fff; cursor: pointer;
}
.badge:hover:not(:disabled):not(.fixe) { border-color: rgba(255, 255, 255, 0.35); }
.badge.fixe, .badge:disabled { cursor: default; }
.badge .dim { color: rgba(255, 255, 255, 0.6); }
.pastille { width: 8px; height: 8px; border-radius: 50%; background: rgba(255, 255, 255, 0.4); flex: none; }
.pastille.pos { background: #6ee7a8; }
.pastille.mixte { background: #f0b73f; }
.pastille.neg { background: #ff8a80; }
.score { font-family: var(--mono); }
.score.pos { color: #6ee7a8; }
.score.mixte { color: #f0b73f; }
.score.neg { color: #ff8a80; }
.detail-plat {
  display: inline-flex; align-items: center; gap: 8px; font-family: var(--mono); font-size: 12px;
  letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255, 255, 255, 0.9); margin: 0 6px 12px 0;
  padding: 4px 11px 4px 8px; border-radius: 99px; background: rgba(12, 8, 18, 0.5); backdrop-filter: blur(6px);
  border: 1px solid rgba(255, 255, 255, 0.16);
}
:root[data-theme="light"] .detail-plat { color: var(--text-dim); background: rgba(255, 255, 255, 0.6); border-color: var(--border); }
.detail-plat :deep(.platform-icon) { width: 15px; height: 15px; }
/* Catégories sous le titre : la pastille sombre de la plateforme, lisible sur n'importe quelle
   image et dans les deux thèmes. */
.detail-cats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; max-width: 760px; }
.detail-cat {
  padding: 4px 11px; border-radius: 99px; font-size: 12px; font-weight: 600; font-family: inherit;
  background: rgba(12, 8, 18, 0.5); border: 1px solid rgba(255, 255, 255, 0.18); color: #fff;
  backdrop-filter: blur(6px); cursor: pointer;
}
.detail-cat:hover { background: rgba(12, 8, 18, 0.75); border-color: rgba(255, 255, 255, 0.4); }
.detail-cat.fixe { cursor: default; }
.detail-cat.fixe:hover { background: rgba(12, 8, 18, 0.5); border-color: rgba(255, 255, 255, 0.18); }
.detail-cat.plus { color: rgba(255, 255, 255, 0.75); border-style: dashed; }
:root[data-theme="light"] .detail-cat { color: var(--text-dim); background: rgba(255, 255, 255, 0.6); border-color: var(--border); }
:root[data-theme="light"] .detail-cat:not(.fixe):hover { color: var(--text); border-color: var(--border-strong); }
.detail-title {
  font-size: clamp(36px, 5vw, 60px); font-weight: 800; letter-spacing: -0.035em; margin: 0; color: #fff;
  line-height: 1; text-shadow: 0 3px 24px rgba(0, 0, 0, 0.4); text-wrap: balance;
}
:root[data-theme="light"] .detail-title { color: var(--text); text-shadow: none; }
/* Démo : le jeu complet, sous le titre. Même pastille sombre que la plateforme, lisible
   sur n'importe quelle image et dans les deux thèmes. */
.demo-de {
  display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 14px; cursor: pointer;
  padding: 6px 14px; border-radius: 99px; font-size: 13.5px; color: rgba(255, 255, 255, 0.9);
  background: rgba(12, 8, 18, 0.5); backdrop-filter: blur(6px); border: 1px solid rgba(255, 255, 255, 0.16);
}
.demo-de:hover { background: rgba(12, 8, 18, 0.7); border-color: rgba(255, 255, 255, 0.3); }
.demo-de-lien { font-weight: 700; color: #fff; }
.detail-actions { grid-column: 2; grid-row: 1; display: flex; gap: 10px; padding-bottom: 6px; z-index: 10; }
.play-wrap { position: relative; }
.btn-play.big .caret { width: 17px; height: 17px; margin-left: 2px; }
.launch-menu {
  /* Le bouton Jouer est tout en bas de .detail-banner (overflow:hidden) : un menu
     ouvert vers le bas déborderait sous la bannière et serait recouvert par le corps
     de la page. On l'ouvre donc vers le haut, où il reste dans la bannière. */
  position: absolute; bottom: calc(100% + 8px); left: 0; z-index: 200; min-width: 230px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
  box-shadow: var(--shadow-hero); padding: 7px; display: flex; flex-direction: column; gap: 2px;
}
.launch-menu-label {
  font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--text-faint);
  font-weight: 700; padding: 6px 9px 4px;
}
.launch-opt {
  display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 9px;
  background: none; border: none; color: var(--text); font-size: 13.5px; text-align: left; width: 100%;
}
.launch-opt:hover { background: var(--surface-2); }
.launch-opt :deep(.platform-icon) { width: 17px; height: 17px; flex: none; }
.launch-opt-name { font-weight: 600; }
.launch-opt-tag {
  margin-left: auto; font-family: var(--mono); font-size: 10.5px; padding: 2px 8px; border-radius: 99px;
  background: var(--surface-3); color: var(--text-faint);
}
.launch-opt-tag.on { background: color-mix(in srgb, var(--manual) 20%, transparent); color: var(--manual); }

/* Bouton favori épinglé : rempli en couleur d'accent. */
.btn-ghost.fav-on { background: var(--accent); color: var(--accent-ink); border-color: transparent; }
.btn-ghost.fav-on:hover { background: var(--accent-hover); }

/* Engrenage « Options du jeu » → menu. Ouvert vers le haut, comme le menu Jouer.
   `display: flex` pour que le bouton s'étire à la hauteur de ses voisins (favori/boutique),
   sinon le wrap s'étire mais pas le bouton → engrenage plus court que les autres. */
.settings-wrap { position: relative; display: flex; }
.settings-menu {
  position: absolute; bottom: calc(100% + 8px); right: 0; z-index: 200; min-width: 190px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
  box-shadow: var(--shadow-hero); padding: 7px; display: flex; flex-direction: column; gap: 2px;
}
.settings-menu-label {
  font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--text-faint);
  font-weight: 700; padding: 6px 9px 4px;
}
.settings-opt {
  display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 9px;
  background: none; border: none; color: var(--text); font-size: 13.5px; text-align: left; width: 100%;
}
.settings-opt svg { width: 17px; height: 17px; flex: none; }
.settings-opt:hover:not(:disabled) { background: var(--surface-2); }
.settings-opt.danger { color: #ff6b6b; }
.settings-opt.danger:hover { background: color-mix(in srgb, #ff6b6b 15%, transparent); }
.settings-opt:disabled { opacity: 0.6; cursor: default; }
/* minmax(0, 1fr) : autorise la colonne gauche à rétrécir sous la largeur de son
   contenu (sinon la rangée de captures en flex élargit le grid et pousse le bandeau
   stats hors de l'écran → scroll horizontal). Les captures scrollent dans leur propre conteneur. */
.detail-body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 40px; padding: 34px 56px 70px; align-items: start; }
.detail-section { margin-bottom: 34px; z-index: 1; }
.detail-section h4 {
  font-size: 13px; text-transform: uppercase; letter-spacing: 0.12em; color: var(--text-faint);
  font-weight: 700; margin: 0 0 16px;
}
.detail-main { min-width: 0; }
/* Remonté dans la marge du haut : il suit les notes de la bannière, avant les sections. */
.achat-xbox {
  display: inline-flex; align-items: center; gap: 10px; margin: -18px 0 26px; padding: 8px 12px; border-radius: 11px;
  font: inherit; font-size: 13.5px; font-weight: 600; color: var(--text-dim); cursor: pointer;
  background: var(--surface); border: 1px solid var(--border-strong); transition: color 0.15s, border-color 0.15s;
}
.achat-xbox:hover, .achat-xbox.on { color: var(--text); }
.achat-xbox:hover { border-color: var(--text-faint); }
.achat-xbox :deep(.platform-icon) { width: 16px; height: 16px; }
.titre-ligne { display: flex; align-items: baseline; gap: 10px; margin-bottom: 16px; }
.titre-ligne h4 { margin: 0; }
.etiquette { font-size: 11.5px; padding: 2px 8px; border-radius: 6px; background: var(--surface-2); color: var(--text-dim); }
.detail-desc { font-size: 15.5px; line-height: 1.7; color: var(--text-dim); max-width: 90ch; margin: 0; }
.detail-chargement { display: flex; align-items: center; gap: 10px; padding: 8px 0 30px; font-size: 14px; color: var(--text-faint); }
.spin { width: 18px; height: 18px; flex: none; border-radius: 50%; border: 2px solid var(--border-strong); border-top-color: var(--accent); animation: spin 0.7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.sec-count {
  display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; margin-left: 8px;
  border-radius: 99px; background: var(--surface-2); color: var(--text-dim);
  font-family: var(--mono); font-size: 11px; font-weight: 700; letter-spacing: 0; vertical-align: middle;
}
.owners-list { display: flex; flex-wrap: wrap; gap: 8px; }
.owner {
  display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px 5px 5px; border-radius: 99px;
  background: var(--surface); border: 1px solid var(--border); color: var(--text-dim); cursor: pointer;
  font-size: 13.5px; transition: all 0.14s;
}
.owner:hover { color: var(--text); border-color: var(--border-strong); transform: translateY(-1px); }
.owner-av { width: 26px; height: 26px; flex: none; border-radius: 50%; overflow: hidden; }
.owner-av img, .owner-av-fb { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; display: grid; place-items: center; }
.owner-av-fb { background: linear-gradient(140deg, #6b6f7a, #3a3d47); color: #fff; font-size: 11px; font-weight: 700; font-family: var(--mono); }
.owner-name { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lightbox {
  position: fixed; inset: 0 0 var(--barre-mobile) 0; z-index: 300; display: grid; place-items: center; padding: 4vh 5vw;
  background: rgba(6, 4, 10, 0.86); backdrop-filter: blur(6px); cursor: zoom-out;
}
.lb-img {
  max-width: 100%; max-height: 92vh; border-radius: 12px; object-fit: contain;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.6); cursor: default;
}
.lb-close, .lb-nav {
  position: fixed; display: grid; place-items: center; border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(14, 10, 20, 0.55);
  color: #fff; backdrop-filter: blur(8px); cursor: pointer;
}
.lb-close { top: 20px; right: 22px; width: 42px; height: 42px; }.lb-close svg { width: 20px; height: 20px; }
.lb-nav { top: 50%; transform: translateY(-50%); width: 48px; height: 48px; }
.lb-nav.prev { left: 20px; }
.lb-nav.next { right: 20px; }
.lb-nav svg { width: 24px; height: 24px; }
.lb-close:hover, .lb-nav:hover { background: rgba(30, 22, 40, 0.8); border-color: rgba(255, 255, 255, 0.35); }
.lb-count {
  position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%);
  font-family: var(--mono); font-size: 12.5px; color: rgba(255, 255, 255, 0.85);
  padding: 5px 12px; border-radius: 99px; background: rgba(14, 10, 20, 0.55); backdrop-filter: blur(8px);
}
/* Collée sous la barre du haut, qui passe par-dessus la fiche (`--hauteur-barre-fiche`). */
.detail-aside { position: sticky; top: calc(var(--hauteur-barre-fiche) + 20px); display: flex; flex-direction: column; gap: 16px; }
.stat-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; padding: 22px; }
.stat-play {
  font-family: var(--mono); font-size: 44px; font-weight: 700; letter-spacing: -0.03em; color: var(--text);
  line-height: 1; font-variant-numeric: tabular-nums;
}
.stat-play span { font-size: 20px; color: var(--text-faint); }
.stat-play.texte { font-size: 34px; white-space: nowrap; }
.stat-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--text-faint); font-weight: 700; margin-top: 8px; }
.stat-rows { margin-top: 22px; display: flex; flex-direction: column; }
.stat-row {
  display: flex; justify-content: space-between; align-items: center; padding: 12px 0;
  border-top: 1px solid var(--border); font-size: 13.5px;
}
.stat-row .k { color: var(--text-dim); display: flex; align-items: center; gap: 9px; }
.stat-row .k svg { width: 15px; height: 15px; color: var(--text-faint); }
.stat-row .v { font-family: var(--mono); color: var(--text); font-variant-numeric: tabular-nums; text-align: right; }
.stat-rows.seules { margin-top: 0; }
.stat-rows.seules .stat-row:first-child { border-top: none; padding-top: 0; }
.liens-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 9px; padding: 16px 18px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
}
.liens-titre { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--text-faint); font-weight: 700; }
.liens-card .lien { background: none; border: none; padding: 0; color: var(--accent); font-size: 13px; font-weight: 600; text-align: left; }
.liens-card .lien:hover { text-decoration: underline; }
.sans-temps { margin: 0; padding: 14px 16px; border-radius: 14px; border: 1px dashed var(--border-strong); font-size: 12.5px; line-height: 1.5; color: var(--text-dim); }
@media (max-width: 980px) {
  .detail-body { grid-template-columns: minmax(0, 1fr); }
  .detail-aside { position: static; }
}
@media (max-width: 820px) {
  .detail-header, .detail-body { padding-left: 22px; padding-right: 22px; }
}
@media (max-width: 620px) {
  /* La bannière suit son contenu : titre, stats et notes ne tiennent pas dans une hauteur fixe. */
  .detail-banner, .detail-banner.riche { height: auto; min-height: 260px; display: flex; flex-direction: column; justify-content: flex-end; }
  .detail-banner-scrim { background: linear-gradient(0deg, var(--bg) 1%, rgba(10, 7, 16, 0.72) 55%, rgba(10, 7, 16, 0.45) 100%); }
  .detail-header, .detail-header.avec-bandeau { position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 14px; padding: 68px 18px 18px; }
  .detail-title { font-size: 30px; }
  /* Le retour reste à portée du pouce quand la fiche défile. */
  .detail-nav { position: fixed; top: 12px; left: 12px; }
  .detail-back { padding: 9px 10px; }
  .detail-back-label, .detail-forward { display: none; }
  .detail-header .detail-actions, .detail-header.avec-bandeau .detail-actions { order: 1; align-self: stretch; }
  .detail-actions .btn-play { flex: 1; justify-content: center; }
  .detail-strip { align-self: stretch; padding: 10px 4px; }
  .strip-cell { flex: 1 1 40%; min-width: 0; padding: 0 12px; }
  .strip-cell.large { min-width: 0; }
  .detail-body { gap: 24px; padding: 18px 18px 40px; }
  .lb-nav { top: auto; bottom: calc(14px + var(--barre-mobile)); transform: none; width: 44px; height: 44px; }
  .lb-count { bottom: calc(24px + var(--barre-mobile)); }
  .lb-close { top: 12px; right: 12px; }
}
</style>
