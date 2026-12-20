import { langueCourante, t } from "../i18n";
import { instantGamingPertinent, regionCourante } from "../i18n/regions";
import { reactive, ref, toRaw } from "vue";
import { champsDuComplement } from "../lib/complement";
import {
  clearExcludedStores as clearExcludedStoresBackend,
  getExcludedStores,
  modeDemo,
  replaceExcludedStores,
  setStoreExcluded,
  storeDeals,
  storeGame,
  storeGameComplement,
  storeIdForSteam,
  storeReprise,
  storeSearch,
  storeSuggest,
} from "../lib/tauri";
import { normaliserTitre } from "./usePossession";
import { useWishlist } from "./useWishlist";
import { useReprise } from "./useReprise";
import { useStoreHome } from "./useStoreHome";
import { useUi } from "./useUi";
import { jeuDeDemo } from "../data/storeMock";
import type { StoreGame, StoreGridItem, StoreItem, StoreSuggestion } from "../types";

/** Critère de tri de la grille « Toutes les offres » (traduit en `sort` ITAD côté Rust). */
export type StoreSort = "featured" | "savings" | "price" | "recent" | "rating";

/** Taille d'une page de la vitrine côté Rust (`store::PAGE_SIZE`). */
const TAILLE_PAGE = 48;

// État partagé (singleton) de la boutique.
const items = ref<StoreGridItem[]>([]);
const loading = ref(false);
const sort = ref<StoreSort>("featured");
const query = ref("");
/** Requête effectivement affichée ("" = vitrine, sinon résultats de recherche). */
const activeQuery = ref("");

const selectedGameId = ref<string | null>(null);
const product = ref<StoreGame | null>(null);
const productLoading = ref(false);
/** La fiche n'a pas pu être chargée (comparateur injoignable ou saturé). */
const productIndisponible = ref(false);
/** La grille (vitrine ou recherche) n'a pas pu être chargée. */
const indisponible = ref(false);

/**
 * Démo web (hors Tauri) : les commandes n'existent pas, on montre des données fictives.
 *
 * 🔑 DANS L'APPLICATION, UNE PANNE N'EST JAMAIS REMPLACÉE PAR LA DÉMO. Le pont renvoie
 * `null` aussi bien hors Tauri que sur une commande en échec : un `?? mock` sans ce test
 * affichait, le comparateur saturé, la fiche de Baldur's Gate 3 (premier jeu de la démo)
 * à la place de n'importe quel jeu cliqué.
 */
const demo = modeDemo;

const { suivre, oublier } = useReprise();

/** Suggestions d'autocomplétion de la barre de recherche. */
const suggestions = ref<StoreSuggestion[]>([]);

/** Pioche en cours (bouton « Au hasard »). */
const randomLoading = ref(false);
/** La grille affiche une sélection aléatoire (et non la vitrine triée). */
const randomMode = ref(false);

/** Dernière page chargée de la grille (« Charger plus »). */
const page = ref(0);
/** La dernière page reçue était pleine : il en reste peut-être une autre. */
const hasMore = ref(false);
const loadingMore = ref(false);

let loadedOnce = false;
/**
 * La grille n'est chargée qu'à l'ouverture de la Boutique (`ensureDeals`).
 * 🔑 `useStore()` est instancié dès le démarrage par `App.vue` (fiche produit globale) :
 * charger la vitrine ici coûtait un appel au comparateur à chaque lancement de Torii,
 * Boutique ouverte ou non.
 */
let dealsLoaded = false;
/** Jeton anti-course : seule la dernière requête lancée applique son résultat. */
let reqToken = 0;
let suggestToken = 0;

/**
 * Liste d'exclusion de boutiques, gérée par l'utilisateur (persistée côté Rust dans
 * `excluded_stores.json`, comme les jeux masqués — survit donc à la fermeture de l'appli).
 * Une boutique exclue est entièrement masquée du comparatif et n'est jamais retenue
 * comme « meilleur prix ». Clé = nom de la boutique (fonctionne aussi pour Instant Gaming,
 * scrapé hors ITAD). Distinct de la catégorisation officiel/revendeur (celle-ci = factuelle,
 * fournie par le backend ; l'exclusion = choix perso de l'utilisateur).
 */
const excludedStores = ref<string[]>([]);

/** Charge la liste d'exclusion depuis le backend (une fois, au premier usage). */
async function loadExcludedStores() {
  const res = await getExcludedStores();
  if (res) excludedStores.value = res;
}

/** true si la boutique est dans la liste d'exclusion de l'utilisateur. */
function isStoreExcluded(name: string): boolean {
  return excludedStores.value.includes(name);
}
/** Ajoute/retire une boutique de la liste d'exclusion (persiste côté Rust). */
async function toggleStoreExcluded(name: string) {
  const excluded = !isStoreExcluded(name);
  // Optimiste : met à jour l'UI immédiatement, puis on aligne sur le backend.
  excludedStores.value = excluded
    ? [...excludedStores.value, name]
    : excludedStores.value.filter((n) => n !== name);
  const res = await setStoreExcluded(name, excluded);
  if (res) excludedStores.value = res;
  onExclusionChanged();
  surModification?.(excludedStores.value);
}
/** Vide la liste d'exclusion (réaffiche toutes les boutiques). */
async function clearExcludedStores() {
  excludedStores.value = [];
  await clearExcludedStoresBackend();
  onExclusionChanged();
  surModification?.([]);
}

/** Prévient `useRevendeursCompte` d'un changement fait ici : il le reporte sur le compte. */
let surModification: ((liste: string[]) => void) | null = null;
export function surRevendeursModifies(rappel: (liste: string[]) => void) {
  surModification = rappel;
}

/** Une liste arrivée du compte : elle remplace la liste locale, sans repartir vers le serveur. */
export async function appliquerRevendeurs(liste: string[]) {
  excludedStores.value = liste;
  await replaceExcludedStores(liste);
  onExclusionChanged();
}

/**
 * La « meilleure offre » d'une carte de grille ou d'une ligne de wishlist est choisie
 * côté Rust : les prix déjà affichés deviennent faux dès que la liste d'exclusion change.
 * On rejoue donc la vue Boutique courante et on marque la wishlist à recharger.
 * (La fiche produit, elle, reçoit TOUTES les offres et filtre en direct — rien à faire.)
 */
function onExclusionChanged() {
  if (activeQuery.value) {
    query.value = activeQuery.value;
    void runSearch();
  } else if (dealsLoaded) {
    void loadHome();
  }
  useStoreHome().invalider();
  useWishlist().invalidate();
}

/** Charge la grille « Toutes les offres » au premier affichage de la Boutique. */
function ensureDeals() {
  if (dealsLoaded) return;
  dealsLoaded = true;
  // ⚠️ Une recherche lancée avant le premier affichage de la Boutique (« Voir dans la
  // boutique » depuis une fiche ou Contacts, quand le titre n'ouvre pas de fiche) : la
  // vitrine l'écrasait en arrivant, et on tombait sur l'accueil avec le titre dans le champ.
  // Vider la recherche recharge la vitrine (`runSearch`).
  if (activeQuery.value) return;
  void loadHome();
}

/** La sélection au hasard affichée : la page de la vitrine d'où elle vient. */
let pioche: { page: number; tri: StoreSort } | null = null;

/**
 * La grille vient d'arriver : prévoit de la relire si ses prix sont de secours, ou si elle est
 * vide parce que le comparateur ne répond pas (il rend alors une liste vide, pas une erreur).
 */
async function suivreGrille(token: number) {
  const prevu = await suivre("grille", {
    jeux: items.value,
    // Un jeu sans offre n'est normal que dans une recherche, où il s'agit souvent d'un jeu à venir.
    manque: !items.value.length || items.value.some((i) => i.price === null && !i.sortie),
    relancer: () => relireGrille(token),
    affiche: () => useUi().section.value === "store",
  });
  if (token === reqToken && !items.value.length && !demo()) indisponible.value = prevu || indisponible.value;
}

/** Relit ce que montre la grille, sans rien effacer : les pages déjà chargées, ou la recherche. */
async function relireGrille(token: number) {
  if (token !== reqToken) return;
  let neufs: StoreGridItem[] = [];
  if (activeQuery.value) {
    neufs = (await storeSearch(activeQuery.value)) ?? [];
  } else if (pioche) {
    // Même sélection, dans le même ordre : seuls les prix changent.
    const parId = new Map((await storeDeals(pioche.page, pioche.tri))?.map((i) => [i.gameId, i]));
    neufs = items.value.length ? items.value.map((i) => parId.get(i.gameId) ?? i) : shuffle([...parId.values()]);
  } else {
    const vus = new Set<string>();
    for (let p = 0; p <= page.value; p++) {
      const lus = await storeDeals(p, sort.value);
      if (!lus?.length) {
        neufs = [];
        break;
      }
      neufs.push(...lus.filter((i) => !vus.has(i.gameId) && vus.add(i.gameId)));
      if (p === page.value) hasMore.value = lus.length >= TAILLE_PAGE - 8;
    }
  }
  if (token !== reqToken) return; // l'utilisateur est passé à autre chose
  if (neufs.length) {
    items.value = neufs;
    indisponible.value = false;
  } else if (!items.value.length && (await storeReprise()) === 0) {
    indisponible.value = false; // il a répondu : il n'y a vraiment rien
  }
  await suivreGrille(token);
}

/** Charge la vitrine (mises en avant / promos) selon le tri courant. */
async function loadHome() {
  dealsLoaded = true;
  loading.value = true;
  activeQuery.value = "";
  randomMode.value = false;
  pioche = null;
  page.value = 0;
  const token = ++reqToken;
  const recu = await storeDeals(0, sort.value);
  if (token !== reqToken) return; // une requête plus récente a pris le relais
  indisponible.value = !recu && !demo();
  const res = recu ?? (demo() ? mockDeals(sort.value) : items.value);
  items.value = res;
  hasMore.value = res.length >= TAILLE_PAGE - 8; // les DLC écartés côté Rust raccourcissent la page
  loading.value = false;
  await suivreGrille(token);
}

/** Ajoute la page suivante de la vitrine à la grille (sans doublon). */
async function loadMore() {
  if (loadingMore.value || !hasMore.value || activeQuery.value || randomMode.value) return;
  loadingMore.value = true;
  const token = reqToken;
  const suivante = page.value + 1;
  const res = await storeDeals(suivante, sort.value);
  loadingMore.value = false;
  if (token !== reqToken || !res) return; // tri changé entre-temps, ou hors Tauri
  // Page vide parce que le comparateur ne répond pas : « Charger plus » reste à sa place.
  if (!res.length && (await storeReprise()) > 0) return;
  const deja = new Set(items.value.map((i) => i.gameId));
  items.value = [...items.value, ...res.filter((i) => !deja.has(i.gameId))];
  page.value = suivante;
  hasMore.value = res.length >= TAILLE_PAGE - 8;
  await suivreGrille(token);
}

/** Lance une recherche (ou revient à la vitrine si la requête est vide). */
async function runSearch() {
  clearSuggestions();
  const q = query.value.trim();
  if (!q) {
    void loadHome();
    return;
  }
  loading.value = true;
  activeQuery.value = q;
  randomMode.value = false;
  pioche = null;
  hasMore.value = false;
  const token = ++reqToken;
  const recu = await storeSearch(q);
  if (token !== reqToken) return;
  indisponible.value = !recu && !demo();
  items.value = recu ?? (demo() ? mockSearch(q) : []);
  loading.value = false;
  await suivreGrille(token);
}

/** Met à jour les suggestions d'autocomplétion pour la saisie courante. */
async function fetchSuggestions(q: string) {
  const query = q.trim();
  if (query.length < 2) {
    suggestions.value = [];
    return;
  }
  const token = ++suggestToken;
  const res = (await storeSuggest(query)) ?? (demo() ? mockSuggest(query) : []);
  if (token !== suggestToken) return; // une frappe plus récente a pris le relais
  suggestions.value = res;
}

/** Vide les suggestions (fermeture du menu). */
function clearSuggestions() {
  suggestToken++; // invalide toute requête en vol
  suggestions.value = [];
}

function setSort(s: StoreSort) {
  // En mode aléatoire, cliquer un tri fait toujours revenir à la vitrine triée.
  if (sort.value === s && !randomMode.value) return;
  sort.value = s;
  // Le tri ne concerne que la vitrine (pas les résultats de recherche).
  if (!activeQuery.value) void loadHome();
}

/**
 * Fiches déjà ouvertes dans la session, 15 minutes : rouvrir une fiche (retour depuis un
 * jeu similaire, deuxième coup d'œil) ne refait ni les appels au comparateur, dont le
 * quota est partagé, ni ceux à Steam. Indexées par région et langue.
 */
const fichesVues = new Map<string, { fiche: StoreGame; at: number }>();
const DUREE_FICHE = 15 * 60_000;
const cleFiche = (gameId: string) => `${regionCourante.value}|${langueCourante.value}|${gameId}`;

/**
 * Retient une fiche complète ; prévoit de relire celle dont les offres manquent ou datent.
 * Instant Gaming ne compte pas : il ne vient pas du comparateur.
 */
async function suivreFiche(fiche: StoreGame | null, gameId: string) {
  const prevu = await suivre("fiche", {
    jeux: fiche ? [fiche] : [],
    manque: !fiche?.prices.some((p) => p.storeName !== "Instant Gaming"),
    relancer: () => relireFiche(gameId),
    affiche: () => selectedGameId.value === gameId,
  });
  if (fiche && !prevu) fichesVues.set(cleFiche(gameId), { fiche, at: Date.now() });
}

/**
 * Complète une fiche affichée sans attendre IGDB (bannière, et ce que Steam n'a pas donné).
 *
 * Sur place, et pas par une copie : c'est le même objet qui est affiché et retenu dans
 * `fichesVues`, peu importe lequel des deux arrive en premier.
 */
async function completerFiche(fiche: StoreGame | null) {
  if (!fiche?.aCompleter || !fiche.appId) return;
  const plus = await storeGameComplement(fiche.appId, fiche.title);
  Object.assign(reactive(fiche), champsDuComplement(fiche, plus));
}

/** Relit la fiche ouverte sans l'effacer : des prix du moment à la place de ceux de secours. */
async function relireFiche(gameId: string) {
  const fiche = await storeGame(gameId);
  if (selectedGameId.value !== gameId) return;
  if (fiche) {
    // Ce que Steam dit du jeu n'a pas changé : le garder évite de couper une vidéo en cours.
    const avant = toRaw(product.value);
    if (avant?.steam) fiche.steam = toRaw(avant.steam);
    product.value = fiche;
    productIndisponible.value = false;
    productLoading.value = false;
    void completerFiche(fiche);
  }
  await suivreFiche(fiche ?? product.value, gameId);
}

/** Ouvre la fiche produit d'un jeu (comparatif de prix + méta). */
async function openProduct(gameId: string) {
  clearSuggestions();
  oublier("fiche");
  selectedGameId.value = gameId;
  const vue = fichesVues.get(cleFiche(gameId));
  if (vue && Date.now() - vue.at < DUREE_FICHE) {
    product.value = vue.fiche;
    productLoading.value = false;
    return;
  }
  product.value = null;
  productLoading.value = true;
  productIndisponible.value = false;
  const reel = await storeGame(gameId);
  // Ne pas écraser si l'utilisateur a déjà changé de fiche / fermé.
  if (selectedGameId.value === gameId) {
    product.value = reel ?? (demo() ? mockGame(gameId) : null);
    productIndisponible.value = !product.value;
    productLoading.value = false;
    void completerFiche(reel);
    if (!demo()) await suivreFiche(reel, gameId);
  }
}

/** Redemande la fiche ouverte (après « indisponible pour l'instant »). */
function retryProduct() {
  const id = selectedGameId.value;
  if (id && id !== "__loading__") void openProduct(id);
}

/** Rejoue ce que montre la grille : la recherche en cours, sinon la vitrine. */
function retryGrid() {
  if (activeQuery.value) {
    query.value = activeQuery.value;
    void runSearch();
  } else {
    void loadHome();
  }
}

/** Mélange une copie du tableau (Fisher-Yates). */
function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Remplit la grille d'une **sélection de jeux au hasard**. Pour varier au-delà des
 * jeux déjà affichés, on tire une page + un tri aléatoires de la vitrine, puis on
 * mélange le résultat (repli sur la vitrine courante si la page tirée est vide).
 * Rappuyer repioche une nouvelle sélection.
 */
async function pickRandom() {
  if (randomLoading.value) return;
  randomLoading.value = true;
  loading.value = true;
  clearSuggestions();
  activeQuery.value = "";
  randomMode.value = true;
  hasMore.value = false;
  const token = ++reqToken;
  try {
    const sorts: StoreSort[] = ["featured", "savings", "price", "recent", "rating"];
    const s = sorts[Math.floor(Math.random() * sorts.length)];
    const page = Math.floor(Math.random() * 15);
    const res = (await storeDeals(page, s)) ?? (demo() ? mockDeals(s) : []);
    if (token !== reqToken) return; // une requête plus récente a pris le relais
    pioche = { page, tri: s };
    const pool: StoreGridItem[] = res.length ? res : items.value;
    items.value = shuffle(pool);
    void suivreGrille(token);
  } finally {
    if (token === reqToken) loading.value = false;
    randomLoading.value = false;
  }
}

function closeProduct() {
  oublier("fiche");
  selectedGameId.value = null;
  product.value = null;
  productLoading.value = false;
}

/**
 * Ouvre la fiche Boutique d'un jeu de la bibliothèque (ou de celle d'un ami).
 * Renvoie `true` si une fiche a pu être ouverte, `false` si on est retombé sur une
 * recherche — l'appelant doit alors montrer la section Boutique pour voir les résultats.
 *
 * 🔑 JAMAIS « LE PREMIER RÉSULTAT ». Chercher « Icarus » ramenait d'abord « Guns of
 * Icarus Online », et c'est sa fiche qui s'ouvrait. Deux chemins sûrs :
 *   - avec un appid Steam (jeu Steam, ou relié à Steam avec certitude), l'identifiant
 *     exact du comparateur ;
 *   - sinon, le titre, mais seulement s'il correspond EXACTEMENT (lettres et chiffres,
 *     sans accents ni ™/®) à une suggestion. Sans ça, la grille de résultats laisse
 *     choisir plutôt que d'ouvrir un autre jeu.
 */
async function openForTitle(title: string, steamAppId?: number | null): Promise<boolean> {
  clearSuggestions();
  // Affiche tout de suite l'overlay en chargement (évite un flash de la vitrine).
  selectedGameId.value = "__loading__";
  product.value = null;
  productLoading.value = true;
  const parAppid = steamAppId ? await storeIdForSteam(steamAppId) : null;
  if (parAppid) {
    await openProduct(parAppid);
    return true;
  }
  // Comparateur injoignable : pas de correspondance, on bascule sur la recherche, qui
  // affichera l'indisponibilité à sa place.
  const exact = titreExact(title, (await proposer(title)) ?? []);
  if (!exact) {
    selectedGameId.value = null;
    productLoading.value = false;
    query.value = title;
    void runSearch();
    return false;
  }
  await openProduct(exact.gameId);
  return true;
}

const proposer = async (titre: string) => (await storeSuggest(titre)) ?? (demo() ? mockSuggest(titre) : null);

function titreExact(titre: string, res: StoreSuggestion[]): StoreSuggestion | undefined {
  const cible = normaliserTitre(titre);
  // Un titre sans lettre latine ni chiffre (japonais, coréen…) se réduit à rien : il
  // « correspondrait » à n'importe quoi, on laisse alors la recherche trancher.
  return cible ? res.find((s) => normaliserTitre(s.title) === cible) : undefined;
}

/**
 * Ouvre la fiche d'un jeu connu sous plusieurs titres (celui d'une autre boutique, avec ou sans
 * son édition), essayés dans l'ordre. Même exigence que `openForTitle` : un titre exact.
 *
 * Sans fiche, rend `"recherche"` si le comparateur propose des jeux proches (la Boutique les
 * montre, à l'appelant d'y aller), `"inconnu"` s'il n'a rien : la page ne bouge alors pas.
 */
async function openForTitles(titres: () => Promise<string[]>): Promise<"fiche" | "recherche" | "inconnu"> {
  clearSuggestions();
  selectedGameId.value = "__loading__";
  product.value = null;
  productLoading.value = true;
  const noms = await titres();
  let aMontrer = false;
  for (const nom of noms) {
    const res = await proposer(nom);
    // Refermée, ou une autre fiche ouverte, pendant l'attente : elle garde la main.
    if (selectedGameId.value !== "__loading__") return "fiche";
    const exact = titreExact(nom, res ?? []);
    if (exact) {
      await openProduct(exact.gameId);
      return "fiche";
    }
    // Comparateur injoignable : la recherche le dira.
    if (!res || res.length) aMontrer = true;
  }
  if (selectedGameId.value !== "__loading__") return "fiche";
  selectedGameId.value = null;
  productLoading.value = false;
  if (!aMontrer) return "inconnu";
  query.value = noms[0];
  void runSearch();
  return "recherche";
}

export function useStore() {
  // Premier usage : la liste des revendeurs masqués (locale, sans réseau). La vitrine,
  // elle, attend l'ouverture de la Boutique (`ensureDeals`).
  if (!loadedOnce) {
    loadedOnce = true;
    void loadExcludedStores();
  }
  return {
    items,
    loading,
    page,
    hasMore,
    loadingMore,
    ensureDeals,
    loadMore,
    sort,
    query,
    activeQuery,
    selectedGameId,
    product,
    productLoading,
    productIndisponible,
    indisponible,
    retryProduct,
    retryGrid,
    suggestions,
    randomLoading,
    randomMode,
    loadHome,
    runSearch,
    setSort,
    openProduct,
    openForTitle,
    openForTitles,
    closeProduct,
    pickRandom,
    fetchSuggestions,
    clearSuggestions,
    excludedStores,
    isStoreExcluded,
    toggleStoreExcluded,
    clearExcludedStores,
  };
}

// --- Données fictives (hors Tauri : preview navigateur) -----------------------

function steamCover(appid: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`;
}
const MOCK_ITEMS: StoreItem[] = [
  { gameId: "m1", title: "Baldur's Gate 3", coverUrl: steamCover("1086940"), price: 44.99, normalPrice: 59.99, savings: 25, storeName: "Steam", buyUrl: "https://store.steampowered.com/app/1086940" },
  { gameId: "m2", title: "Cyberpunk 2077", coverUrl: steamCover("1091500"), price: 17.99, normalPrice: 59.99, savings: 70, storeName: "GOG", buyUrl: "https://www.gog.com/" },
  { gameId: "m3", title: "Elden Ring", coverUrl: steamCover("1245620"), price: 34.99, normalPrice: 59.99, savings: 42, storeName: "Green Man Gaming", buyUrl: "https://www.greenmangaming.com/" },
  { gameId: "m4", title: "Hades", coverUrl: steamCover("1145360"), price: 12.49, normalPrice: 24.99, savings: 50, storeName: "Steam", buyUrl: "https://store.steampowered.com/app/1145360" },
  { gameId: "m5", title: "The Witcher 3: Wild Hunt", coverUrl: steamCover("292030"), price: 7.99, normalPrice: 39.99, savings: 80, storeName: "GOG", buyUrl: "https://www.gog.com/" },
  { gameId: "m6", title: "Hollow Knight", coverUrl: steamCover("367520"), price: 7.49, normalPrice: 14.99, savings: 50, storeName: "Humble Store", buyUrl: "https://www.humblebundle.com/" },
  { gameId: "m7", title: "Disco Elysium", coverUrl: steamCover("632470"), price: 11.99, normalPrice: 39.99, savings: 70, storeName: "Fanatical", buyUrl: "https://www.fanatical.com/" },
  { gameId: "m8", title: "Stardew Valley", coverUrl: steamCover("413150"), price: 10.49, normalPrice: 13.99, savings: 25, storeName: "Steam", buyUrl: "https://store.steampowered.com/app/413150" },
];

function mockDeals(sort: StoreSort): StoreItem[] {
  const by = [...MOCK_ITEMS];
  if (sort === "savings") by.sort((a, b) => b.savings - a.savings);
  else if (sort === "price") by.sort((a, b) => a.price - b.price);
  return by;
}

function mockSearch(q: string): StoreItem[] {
  const s = q.toLowerCase();
  return MOCK_ITEMS.filter((i) => i.title.toLowerCase().includes(s));
}

function mockSuggest(q: string): StoreSuggestion[] {
  const s = q.toLowerCase();
  return MOCK_ITEMS.filter((i) => i.title.toLowerCase().includes(s))
    .slice(0, 8)
    .map((i) => ({ gameId: i.gameId, title: i.title, coverUrl: i.coverUrl }));
}

function mockGame(gameId: string): StoreGame {
  const it = MOCK_ITEMS.find((i) => i.gameId === gameId) ?? jeuDeDemo(gameId) ?? MOCK_ITEMS[0];
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    gameId,
    title: it.title,
    coverUrl: it.coverUrl,
    heroUrl: it.coverUrl, // (mock : réutilise la jaquette)
    cheapestEver: r2(it.price * 0.8),
    low1y: r2(it.price * 0.85),
    low3m: r2(it.price * 0.95),
    developers: [t("demo.studioFictif")],
    // Même règle que Rust (`locale::zone_euro`) : pas d'Instant Gaming hors zone euro,
    // sinon la démo montrerait une offre que l'application réelle ne propose jamais.
    prices: [
      { storeName: "Instant Gaming", price: r2(it.price - 2), retailPrice: it.normalPrice, savings: it.savings + 5, buyUrl: "https://www.instant-gaming.com/", drm: ["Steam"] },
      { storeName: it.storeName, price: it.price, retailPrice: it.normalPrice, savings: it.savings, buyUrl: it.buyUrl },
      { storeName: "Steam", price: r2(it.price + 3), retailPrice: it.normalPrice, savings: Math.max(0, it.savings - 8), buyUrl: "https://store.steampowered.com/" },
      { storeName: "Epic Games Store", price: r2(it.price + 5), retailPrice: it.normalPrice, savings: Math.max(0, it.savings - 12), buyUrl: "https://store.epicgames.com/" },
    ].filter((p) => instantGamingPertinent.value || p.storeName !== "Instant Gaming"),
    description: t("demo.descriptionBoutique"),
    genre: t("demo.genres.actionRpg"),
    developer: t("demo.studioFictif"),
    year: 2023,
    screenshots: [],
  };
}
