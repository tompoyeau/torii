import { t, type Cle } from "../i18n";
import { fusionnerAppareils } from "./libraries";
import { CLE_A_ENVOYER, CLE_COMPTE } from "./revendeurs";
import type {
  Abonnement, GameDto, GameMeta, LibGame, LibraryIndex, LibrarySnapshot, OwnedGameSheet, PlatformId, Sortie, StatsJeu, ToriiAccount, ToriiBlocked, ToriiDevice, ToriiSignIn, WishlistItem,
} from "../types";

/**
 * Le « backend » de la version web : ce que le Rust fait dans l'application, fait ici en
 * parlant aux Workers. `lib/tauri.ts` y envoie les commandes qu'il enverrait à Rust, et le
 * reste de l'interface ne voit pas la différence.
 *
 * Deux services : `torii-api` (compte, bibliothèques) et `torii-store` (la Boutique, ouverte aussi
 * sans compte).
 *
 * ⚠️ Une commande absente d'ici n'existe pas sur le web : `call` rend alors sa valeur de repli,
 * et les ponts qui laissent remonter leurs erreurs lèvent. C'est voulu pour tout ce qui suppose
 * un PC : lancer un jeu, connecter un launcher, publier sa présence.
 */

type Args = Record<string, unknown>;

const API = import.meta.env.VITE_TORII_API ?? "https://torii-api.topo-host.com";
const BOUTIQUE = import.meta.env.VITE_TORII_STORE ?? "https://torii-store.topo-host.com";
const DELAI_MS = 20_000;

// --- Session ------------------------------------------------------------------------

const CLE_SESSION = "torii.session";

/**
 * Le jeton de session, dans ce navigateur.
 *
 * ⚠️ Pas de cookie : l'API et la page ne sont pas sur le même site, et Safari les bloque dans ce
 * cas. Le jeton n'existe donc que dans le `localStorage`, et la page ne doit jamais afficher de
 * HTML tiers (aucun `v-html` sur du contenu venu d'ailleurs). Chaque session se ferme depuis
 * Paramètres → Réseau Torii, sur n'importe quel appareil.
 */
function lireJeton(): string | null {
  try {
    return localStorage.getItem(CLE_SESSION);
  } catch {
    return null; // Navigation privée stricte : pas de stockage, donc pas de session durable.
  }
}

function ecrireJeton(jeton: string | null) {
  try {
    if (jeton) localStorage.setItem(CLE_SESSION, jeton);
    else localStorage.removeItem(CLE_SESSION);
  } catch {
    // Rien à faire : la session ne survivra pas à la page, c'est tout.
  }
}

/** Une session existe-t-elle dans ce navigateur ? Sans appel réseau. */
export const sessionPresente = () => lireJeton() !== null;

// --- Visite sans compte ---------------------------------------------------------------

const CLE_VISITE = "torii.visite";
/** Un laissez-passer presque fini se refait à l'entrée plutôt qu'au milieu de la visite. */
const MARGE_VISITE_MS = 3_600_000;
/** Refusé aussitôt reçu, il le serait encore : recharger la page tournerait en boucle. */
const VISITE_NEUVE_MS = 60_000;

/** Ce que rend le contrôle anti-robot (`server/src/visite.js`), sans quoi la Boutique ne répond pas. */
interface Visite {
  jeton: string;
  depuis: number;
  jusqua: number;
}

let visite: Visite | null = lireVisite();

function lireVisite(): Visite | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_VISITE) ?? "null");
    return typeof v?.jeton === "string" && typeof v.depuis === "number" && typeof v.jusqua === "number" ? v : null;
  } catch {
    return null;
  }
}

function garderVisite(v: Visite | null) {
  visite = v;
  try {
    if (v) localStorage.setItem(CLE_VISITE, JSON.stringify(v));
    else localStorage.removeItem(CLE_VISITE);
  } catch {
    // Sans stockage, le laissez-passer ne vaut que pour cette page.
  }
}

/** Peut-on entrer sans repasser le contrôle anti-robot ? Un compte l'a passé en se connectant. */
export const entreeLibre = () => sessionPresente() || (!!visite && visite.jusqua - MARGE_VISITE_MS > Date.now());

/** Échange un jeton anti-robot contre le laissez-passer de la journée. */
export async function ouvrirVisite(captcha: string): Promise<void> {
  const { jeton, duree } = await envoyer<{ jeton: string; duree: number }>("/v1/visite", { captcha });
  garderVisite({ jeton, depuis: Date.now(), jusqua: Date.now() + duree * 1000 });
}

/**
 * Fin de session : le jeton, et ce qui appartient au compte. Sur un navigateur partagé, les
 * choix du compte précédent ne doivent pas se mêler à ceux du suivant.
 */
function oublierLaSession() {
  ecrireJeton(null);
  try {
    for (const cle of [CLE_EXCLUS, CLE_COMPTE, CLE_A_ENVOYER]) localStorage.removeItem(cle);
  } catch {
    // Sans stockage, il n'y a rien à oublier.
  }
}

/** Le nom de cet appareil dans « Mes appareils » : à défaut de mieux, son système. */
function nomAppareil(): string {
  const ua = navigator.userAgent;
  const systeme = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return systeme ? `Navigateur ${systeme}` : "Navigateur";
}

// --- Transport ----------------------------------------------------------------------

/**
 * Un appel à l'un des services. Lève une `Error` au message lisible : les messages du serveur
 * sont écrits pour être montrés tels quels (« Code incorrect. »). `surReponse` reçoit la réponse
 * avant son corps, ou `null` si rien n'est revenu.
 */
async function appel<T>(
  base: string,
  chemin: string,
  init: RequestInit = {},
  surReponse?: (reponse: Response | null) => void,
): Promise<T> {
  const jeton = lireJeton();
  const headers = new Headers(init.headers);
  if (jeton) headers.set("authorization", `Bearer ${jeton}`);
  else if (visite && base === BOUTIQUE) headers.set("authorization", `Visite ${visite.jeton}`);
  if (init.body) headers.set("content-type", "application/json");

  let reponse: Response;
  try {
    reponse = await fetch(`${base}${chemin}`, { ...init, headers, signal: AbortSignal.timeout(DELAI_MS) });
  } catch {
    surReponse?.(null);
    throw new Error(t("web.injoignable"));
  }
  surReponse?.(reponse);

  const corps = await reponse.json().catch(() => null);
  if (reponse.ok) return corps as T;

  // 🔑 Session expirée ou fermée depuis un autre appareil : on repart en visiteur.
  // Recharger est le seul moyen sûr de ne rien laisser en mémoire du compte précédent.
  if (reponse.status === 401 && jeton) {
    oublierLaSession();
    window.location.reload();
  }
  // Laissez-passer fini ou absent : la page repart par le contrôle anti-robot, et garde son adresse.
  if (corps?.error === "visite_requise" && !jeton && !(visite && Date.now() - visite.depuis < VISITE_NEUVE_MS)) {
    garderVisite(null);
    window.location.reload();
  }
  const refus = REFUS[corps?.error as string];
  if (refus) throw new Error(t(refus));
  throw new Error(corps?.message ?? t("web.injoignable"));
}

/**
 * Les refus du serveur pendant la connexion et l'inscription (`server/src/auth.js`, `quotas.js`,
 * `pseudo.js`), dans la langue de l'interface : lui n'écrit qu'en français.
 */
const REFUS: Record<string, Cle> = {
  trop_de_requetes: "web.refus.tropDeRequetes",
  captcha_refuse: "web.captcha.refuse",
  visite_requise: "web.captcha.refuse",
  email_invalide: "web.refus.emailInvalide",
  adresse_jetable: "web.refus.adresseJetable",
  adresse_bloquee: "web.refus.adresseBloquee",
  trop_frequent: "web.refus.tropFrequent",
  trop_d_envois: "web.refus.tropDEnvois",
  codes_epuises: "web.refus.codesEpuises",
  envois_epuises: "web.refus.envoisEpuises",
  comptes_epuises: "web.refus.comptesEpuises",
  envoi_impossible: "web.refus.envoiImpossible",
  code_expire: "web.refus.codeExpire",
  code_incorrect: "web.refus.codeIncorrect",
  trop_d_essais: "web.refus.tropDEssais",
  inscription_expiree: "comptes.torii.inscriptionExpiree",
  pseudo_manquant: "comptes.torii.pseudoErreur.longueur",
  pseudo_longueur: "comptes.torii.pseudoErreur.longueur",
  pseudo_caracteres: "comptes.torii.pseudoErreur.caracteres",
  pseudo_alphabets: "comptes.torii.pseudoErreur.alphabets",
  pseudo_reserve: "comptes.torii.pseudoErreur.reserve",
  pseudo_refuse: "comptes.torii.pseudoErreur.refuse",
  pseudo_pris: "comptes.torii.pseudoErreur.pris",
  pseudo_trop_tot: "comptes.torii.pseudoErreur.tropTot",
};

const api = <T>(chemin: string, init?: RequestInit) => appel<T>(API, chemin, init);

const envoyer = <T>(chemin: string, corps: unknown, methode = "POST") =>
  api<T>(chemin, { method: methode, body: JSON.stringify(corps) });

// --- La Boutique --------------------------------------------------------------------

/** Région et langue, transmises par `set_locale` : le Worker en a besoin à chaque appel. */
let locale = { langue: "en", region: "US" };

const CLE_EXCLUS = "torii.revendeursMasques";

/**
 * Revendeurs masqués : ceux du compte, gardés ici pour partir à chaque appel (`useRevendeursCompte`
 * les tient alignés). La fiche produit reçoit toutes les offres et filtre elle-même ; le reste
 * passe par le Worker, seul à pouvoir choisir la meilleure offre.
 */
function lireExclus(): string[] {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE_EXCLUS) ?? "[]");
    return Array.isArray(liste) ? liste.filter((n) => typeof n === "string") : [];
  } catch {
    return [];
  }
}

function ecrireExclus(liste: string[]): string[] {
  try {
    localStorage.setItem(CLE_EXCLUS, JSON.stringify(liste));
  } catch {
    // Sans stockage, le choix ne vaudra que pour cette page.
  }
  return liste;
}

/** Quand redemander ce que la Boutique n'a pas pu donner (ms), comme `metadata::store::reprise`. */
let repriseA = 0;
const REPRISE_DEFAUT = 60;

/**
 * Le Worker signale une réponse incomplète ou de secours (`x-torii-partiel`) et dans combien de
 * secondes revenir (`x-torii-reprise`). Un refus ou une panne valent une minute.
 */
function noterReprise(reponse: Response | null) {
  if (reponse?.ok && !reponse.headers.has("x-torii-partiel")) return;
  if (reponse && !reponse.ok && reponse.status < 500 && reponse.status !== 429) return;
  const annonce = Number(reponse?.headers.get("x-torii-reprise") ?? reponse?.headers.get("retry-after"));
  repriseA = Math.max(repriseA, Date.now() + (annonce > 0 ? annonce : REPRISE_DEFAUT) * 1000);
}

/** Une route du Worker, avec ce dont dépend toute réponse : région, langue, revendeurs masqués. */
function boutique<T>(chemin: string, parametres: Record<string, string | number | null | undefined> = {}): Promise<T> {
  const q = new URLSearchParams({ region: locale.region, langue: locale.langue });
  for (const [cle, valeur] of Object.entries(parametres)) {
    if (valeur !== null && valeur !== undefined && valeur !== "") q.set(cle, String(valeur));
  }
  for (const nom of lireExclus()) q.append("exclus", nom);
  return appel<T>(BOUTIQUE, `${chemin}?${q}`, {}, noterReprise);
}

// --- La bibliothèque ----------------------------------------------------------------

const PLATEFORMES: readonly string[] = ["steam", "epic", "gog", "riot", "ubisoft", "ea", "battlenet", "xbox", "manual", "detected"];

/**
 * Un jeu synchronisé, une entrée par launcher : `mergeDuplicates` en refait une seule carte
 * multi-sources, exactement comme avec le scan d'un PC.
 *
 * ⚠️ `installed: false` ne veut rien dire ici : le serveur ne sait pas ce qui est installé où,
 * et l'interface web n'en parle pas. La liste envoyée par le PC est volontairement pauvre, parce
 * que les amis peuvent la lire : le temps de jeu arrive à part, s'il a été autorisé.
 */
function versDtos(jeu: LibGame, stats?: StatsJeu): GameDto[] {
  const plateformes = jeu.platforms.filter((p) => PLATEFORMES.includes(p));
  return (plateformes.length ? plateformes : ["manual"]).map((platform) => ({
    id: `${platform}:${jeu.key}`,
    title: jeu.title,
    platform: platform as PlatformId,
    installed: false,
    owned: true,
    familyShared: !!jeu.familyShared,
    sizeGb: 0,
    coverUrl: jeu.cover ?? null,
    launchTarget: platform === "steam" && jeu.steamAppId ? String(jeu.steamAppId) : "",
    playtimeMinutes: stats?.minutes ?? null,
    lastPlayed: stats?.lastPlayed ?? null,
  }));
}

/**
 * Le temps de jeu de mes appareils, par jeu. Sans l'option sur le PC, il n'y a simplement rien.
 * Deux PC voient souvent le même compte Steam : on garde le plus grand temps et la session la plus récente.
 */
async function tempsDeJeu(index: LibraryIndex): Promise<Map<string, StatsJeu>> {
  const listes = await Promise.all(
    index.mine.map((e) =>
      api<{ games: StatsJeu[] }>(`/v1/library-stats/${e.deviceId}`)
        .then((r) => r.games)
        // Le temps de jeu n'est qu'un complément : la bibliothèque s'affiche sans lui.
        .catch(() => [] as StatsJeu[]),
    ),
  );
  const parCle = new Map<string, StatsJeu>();
  for (const stats of listes.flat()) {
    const deja = parCle.get(stats.key);
    parCle.set(stats.key, {
      key: stats.key,
      minutes: Math.max(deja?.minutes ?? 0, stats.minutes ?? 0) || undefined,
      lastPlayed: Math.max(deja?.lastPlayed ?? 0, stats.lastPlayed ?? 0) || undefined,
    });
  }
  return parCle;
}

/** Ma bibliothèque : l'union de ce qu'ont déposé mes appareils. Vide sans session. */
async function bibliotheque(): Promise<GameDto[]> {
  if (!sessionPresente()) return [];
  const index = await api<LibraryIndex>("/v1/library");
  const stats = tempsDeJeu(index);
  const instantanes = await Promise.all(
    index.mine.map((e) =>
      api<LibrarySnapshot>(`/v1/library/${e.accountId}/${e.deviceId}`)
        .then((s) => s.games)
        // Un appareil illisible (retiré entre-temps) ne doit pas vider toute la vue.
        .catch(() => [] as LibGame[]),
    ),
  );
  const parCle = await stats;
  return fusionnerAppareils(instantanes).flatMap((jeu) => versDtos(jeu, parCle.get(jeu.key)));
}

// --- La wishlist ----------------------------------------------------------------------

/** Ce que rend `GET /v1/me/wishlist` (`server/src/wishlist.js`). */
interface WishlistCompte {
  items: { gameId: string; steamAppid: number | null; title: string; coverUrl: string | null }[];
  steam: { items: { appId: number; gameId: string; title: string; coverFallbackUrl: string | null }[]; updatedAt: number } | null;
}

/** Les prix d'un jeu, tels que les rend `/v1/prices` (`store/src/wishlist.js`). */
type PrixWishlist = Pick<WishlistItem, "price" | "normalPrice" | "savings" | "storeName" | "buyUrl" | "historyLow" | "currency" | "releve">;

/** Une tranche d'ITAD par appel au Worker : sa limite, et une adresse qui reste courte. */
const TRANCHE_PRIX = 200;

/** Une tranche de Steam par appel au Worker : sa limite (`/v1/releases`, 100 jeux). */
const TRANCHE_SORTIES = 100;

/** La sortie des jeux de la wishlist selon Steam, comme `wishlist_sorties` dans l'application. */
async function sortiesWishlist(appIds: number[]): Promise<Record<string, Sortie>> {
  const uniques = [...new Set(appIds.filter((a) => a > 0))];
  const sorties: Record<string, Sortie> = {};
  for (let i = 0; i < uniques.length; i += TRANCHE_SORTIES) {
    const tranche = uniques.slice(i, i + TRANCHE_SORTIES);
    Object.assign(sorties, (await boutique<{ releases: Record<string, Sortie> }>("/v1/releases", { appids: tranche.join(",") })).releases);
  }
  return sorties;
}

const capsule = (appId: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`;

/** Un jeu de la wishlist, encore sans prix : comme `metadata::store` dans l'application. */
function sansPrix(appId: number, gameId: string, title: string, coverUrl: string, coverFallbackUrl: string | null): WishlistItem {
  return {
    appId,
    gameId,
    title,
    coverUrl,
    coverFallbackUrl,
    price: null,
    normalPrice: null,
    savings: 0,
    storeName: "",
    buyUrl: "",
    historyLow: null,
  };
}

/**
 * La wishlist complète, comme `wishlist_all` dans l'application : la wishlist Steam (la copie
 * déposée par le PC, dans l'ordre de Steam), puis les jeux suivis dans Torii qu'elle n'a pas
 * déjà, le tout avec ses prix.
 *
 * Si le comparateur ne répond pas, la liste s'affiche sans prix plutôt que pas du tout.
 */
async function wishlistComplete(): Promise<WishlistItem[]> {
  if (!sessionPresente()) return [];
  const compte = await api<WishlistCompte>("/v1/me/wishlist");
  const steam = compte.steam?.items ?? [];
  const jeuxSteam = new Set(steam.map((j) => j.gameId).filter(Boolean));
  const appsSteam = new Set(steam.map((j) => j.appId));

  const items = [
    ...steam.map((j) => sansPrix(j.appId, j.gameId, j.title, capsule(j.appId), j.coverFallbackUrl)),
    ...compte.items
      .filter((j) => !jeuxSteam.has(j.gameId) && !(j.steamAppid && appsSteam.has(j.steamAppid)))
      .map((j) =>
        // Un jeu aussi sur Steam : sa capsule d'abord, la jaquette retenue en repli.
        j.steamAppid
          ? sansPrix(j.steamAppid, j.gameId, j.title, capsule(j.steamAppid), j.coverUrl)
          : sansPrix(0, j.gameId, j.title, j.coverUrl ?? "", null),
      ),
  ];

  const ids = [...new Set(items.map((i) => i.gameId).filter(Boolean))];
  const prix: Record<string, PrixWishlist> = {};
  for (let i = 0; i < ids.length; i += TRANCHE_PRIX) {
    const tranche = ids.slice(i, i + TRANCHE_PRIX);
    try {
      Object.assign(prix, (await boutique<{ prices: Record<string, PrixWishlist> }>("/v1/prices", { ids: tranche.join(",") })).prices);
    } catch (err) {
      console.error("[torii] prix de la wishlist indisponibles", err);
      break;
    }
  }
  return items.map((it) => (prix[it.gameId] ? { ...it, ...prix[it.gameId] } : it));
}

// --- Les commandes ------------------------------------------------------------------

const COMMANDES: Record<string, (a: Args) => Promise<unknown>> = {
  set_locale: async ({ language, region }) => {
    locale = { langue: String(language), region: String(region) };
  },

  // Compte
  torii_request_code: async ({ email, captcha }) => {
    const r = await envoyer<{ devCode?: string }>("/v1/auth/request-code", { email, captcha, langue: locale.langue });
    return r.devCode ?? null;
  },
  // `deferProfile` : comme l'application, rien ne se crée avant le choix du pseudo (`torii_signup`).
  torii_verify: async ({ email, code }): Promise<ToriiSignIn> => {
    const r = await envoyer<{ token?: string; account?: ToriiAccount; signupToken?: string }>("/v1/auth/verify", {
      email,
      code,
      device: nomAppareil(),
      deferProfile: true,
    });
    if (r.signupToken) return { account: null, created: true, signupToken: r.signupToken };
    if (!r.token || !r.account) throw new Error(t("web.injoignable"));
    ecrireJeton(r.token);
    return { account: r.account, created: false, signupToken: null };
  },
  torii_signup: async ({ signupToken, displayName }): Promise<ToriiAccount> => {
    const r = await envoyer<{ token: string; account: ToriiAccount }>("/v1/auth/signup", {
      signupToken,
      displayName,
      device: nomAppareil(),
    });
    ecrireJeton(r.token);
    return r.account;
  },
  torii_me: async () => {
    if (!sessionPresente()) return null;
    return (await api<{ account: ToriiAccount }>("/v1/me")).account;
  },
  torii_logout: async () => {
    // Le jeton part même si l'appel échoue : une panne réseau ne doit pas empêcher de se déconnecter.
    try {
      await envoyer("/v1/auth/logout", {});
    } finally {
      oublierLaSession();
    }
  },
  // La session n'est oubliée qu'une fois le compte effacé : un échec doit pouvoir se retenter.
  torii_delete_account: async () => {
    await api("/v1/me", { method: "DELETE" });
    oublierLaSession();
  },
  torii_set_profile: async ({ displayName }) =>
    (await envoyer<{ account: ToriiAccount }>("/v1/me", { displayName }, "PATCH")).account,
  torii_devices: async () => (await api<{ sessions: ToriiDevice[] }>("/v1/sessions")).sessions,
  torii_revoke_device: ({ id }) => api(`/v1/sessions/${id}`, { method: "DELETE" }),
  torii_revoke_other_devices: () => api("/v1/sessions", { method: "DELETE" }),
  // Bloquer se fait depuis la liste d'amis, donc sur le PC. Voir la liste et débloquer marchent partout.
  torii_blocked: async () => (await api<{ blocked: ToriiBlocked[] }>("/v1/friends/blocked")).blocked,
  torii_unblock: ({ accountId }) => api(`/v1/friends/blocked/${accountId}`, { method: "DELETE" }),

  // Bibliothèque
  scan_library: () => bibliotheque(),
  library_index: () => api<LibraryIndex>("/v1/library"),

  // Boutique
  // Même marge que l'application : voir `metadata::store::reprise`.
  store_reprise: async () => (Date.now() < repriseA + 30_000 ? Math.max(1, Math.ceil((repriseA - Date.now()) / 1000)) : 0),
  store_home: () => boutique("/v1/home"),
  store_deals: ({ page, sort }) => boutique("/v1/deals", { page: page as number, sort: sort as string }),
  store_shelf: ({ kind, tag }) => boutique("/v1/shelf", { kind: kind as string, tag: tag as number | null }),
  store_tags: () => boutique("/v1/tags"),
  store_browse: ({ tags, sort, page }) =>
    boutique("/v1/browse", { tags: (tags as number[]).join(","), sort: sort as string, page: page as number }),
  store_game_extras: ({ appId, dlc, tags }) =>
    boutique("/v1/extras", { appId: appId as number, dlc: (dlc as number[]).join(","), tags: (tags as number[]).join(",") }),
  store_search: ({ query }) => boutique("/v1/search", { q: query as string }),
  store_suggest: ({ query }) => boutique("/v1/suggest", { q: query as string }),
  store_game: ({ gameId }) => boutique(`/v1/game/${encodeURIComponent(gameId as string)}`),
  store_id_for_steam: async ({ appId }) => (await boutique<{ id: string | null }>(`/v1/id-for-steam/${appId}`)).id,
  store_instant_gaming: async ({ title, appId }) =>
    (await boutique<{ lien: string | null }>("/v1/instant-gaming", { titre: title as string, appId: appId as number | null })).lien,
  lien_partage: async ({ titre }) => (await boutique<{ lien: string | null }>("/v1/share", { titre: titre as string })).lien,

  // Fiche d'un jeu de la bibliothèque. Le titre ne sert que si le PC n'a pas donné d'appid Steam.
  enrich_game: async ({ title, platform, launchTarget }) => {
    const appId = platform === "steam" && launchTarget ? (launchTarget as string) : null;
    return (await boutique<{ meta: GameMeta | null }>("/v1/meta", { appId, titre: appId ? null : (title as string) })).meta;
  },
  owned_game_sheet: async ({ title, steamAppid }) =>
    (
      await boutique<{ fiche: OwnedGameSheet | null }>("/v1/owned", {
        appId: steamAppid as number | null,
        titre: steamAppid ? null : (title as string),
      })
    ).fiche,
  steam_current_players: async ({ appid }) => (await boutique<{ joueurs: number | null }>(`/v1/players/${appid}`)).joueurs,

  // Revendeurs masqués
  get_excluded_stores: async () => lireExclus(),
  set_store_excluded: async ({ name, excluded }) => {
    const reste = lireExclus().filter((n) => n !== name);
    return ecrireExclus(excluded ? [...reste, String(name)] : reste);
  },
  clear_excluded_stores: async () => ecrireExclus([]),
  replace_excluded_stores: async ({ stores }) => ecrireExclus(stores as string[]),
  torii_set_hidden_stores: ({ stores }) => envoyer("/v1/me/hidden-stores", { stores }, "PUT"),

  // Wishlist : le compte est la wishlist. Steam suit quand le PC repasse (`wishlist_compte.rs`).
  wishlist_all: () => wishlistComplete(),
  wishlist_sorties: ({ appIds }) => sortiesWishlist(appIds as number[]),
  store_abonnements: async ({ ids }) =>
    (await boutique<{ subs: Record<string, Abonnement[]> }>("/v1/subs", { ids: (ids as string[]).join(",") })).subs,
  // Pas de produit PC ici : rien ne s'installe depuis le web.
  store_gamepass_formules: async ({ titre }) => ({
    formules: (await boutique<{ formules: string[] }>("/v1/gamepass", { titre: titre as string })).formules,
    produitPc: null,
  }),
  wishlist_ids: async () =>
    sessionPresente() ? (await api<WishlistCompte>("/v1/me/wishlist")).items.map((j) => j.gameId) : [],
  wishlist_add: async ({ id, title, coverUrl }) => {
    await envoyer(`/v1/me/wishlist/${encodeURIComponent(String(id))}`, { title, coverUrl }, "PUT");
    return false; // Pas Steam : c'est le PC qui l'y ajoutera.
  },
  wishlist_remove: ({ id }) => api(`/v1/me/wishlist/${encodeURIComponent(String(id))}`, { method: "DELETE" }),
};

/** Cette commande existe-t-elle sur le web ? */
export const commandeConnue = (cmd: string) => Object.prototype.hasOwnProperty.call(COMMANDES, cmd);

/** Exécute une commande. Lève si elle échoue, ou si elle n'existe pas sur le web. */
export async function commandeWeb<T>(cmd: string, args: Args = {}): Promise<T> {
  if (!commandeConnue(cmd)) throw new Error(t("web.pasSurLeWeb"));
  return (await COMMANDES[cmd](args)) as T;
}
