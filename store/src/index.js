/**
 * Torii — la Boutique pour la version web : Steam choisit les jeux, le comparateur donne le prix.
 *
 * Un navigateur ne peut pas faire ce que fait l'application installée : Steam n'autorise pas les
 * appels depuis une page, et le proxy IGDB/ITAD non plus, volontairement. Ce Worker compose donc
 * les mêmes réponses que les commandes `store_*` de l'application, côté serveur, avec les mêmes
 * noms de champs : le front les affiche sans savoir d'où elles viennent.
 *
 * Distinct de `proxy/` (qui relaie sans rien composer et détient les clés) et de `server/` (qui
 * détient les comptes) : ce Worker ne détient ni clé, ni compte. Il passe par les deux autres via
 * des service bindings.
 *
 * 🔑 UNE RÉPONSE POUR TOUT LE MONDE. Tout ce qui sort d'ici est public et ne dépend que de la
 * région, de la langue et des revendeurs masqués : ce qu'un utilisateur a demandé sert aux autres
 * pendant dix minutes, sans un appel à Steam ni au comparateur.
 *
 * La Boutique s'ouvre sans compte (`OUVERTES`), une fois le contrôle anti-robot passé. Ce qui sert la bibliothèque et la wishlist exige
 * une session Torii (`Authorization: Bearer <jeton>`). Le quota du comparateur étant partagé avec
 * l'application PC, le proxy tient un plafond à part pour les visiteurs.
 *
 * Bindings (wrangler.toml) : PROXY, AUTH, RL_IP, RL_COMPTE. Variable : ORIGINES.
 */

import { reseau } from "../../server/src/quotas.js";
import { empreinte, fail, json, lireContexte, memo } from "./lib.js";
import { lienPartage, lienSteam, metaSteam, metaTitre } from "./igdb.js";
import { fichePossede, joueursEnCeMoment } from "./possede.js";
import { deals, search, suggest, triItad } from "./offres.js";
import { game } from "./produit.js";
import { appdetails, sortiesOuPanne } from "./steam.js";
import { lienInstantGaming } from "./instant_gaming.js";
import { MAX_ABONNEMENTS, abonnementsGroupes } from "./itad.js";
import { MAX_TITRE_GAMEPASS, formulesGamePass, titreNormalise } from "./gamepass.js";
import { extras, home, idPourSteam, parcourir, rayonValide, shelf, tagsBoutique, valeurTri } from "./vitrine.js";
import { MAX_PRIX, prixWishlist } from "./wishlist.js";

const MAX_ID = 4_294_967_295;
const MAX_DLC = 50;
const MAX_TAGS = 20;
const MAX_TAGS_PARCOURS = 10;
const MAX_PAGE = 200;
const MAX_RECHERCHE = 100;
const MAX_TITRE = 120;
/** Jeux par demande de sorties : la question à Steam passe dans l'adresse (414 à 300 jeux). */
const MAX_SORTIES = 100;
const JEU = /^[0-9a-fA-F-]{8,40}$/;

/** À incrémenter si la forme des réponses change : les anciennes ne seront plus relues. */
const VERSION_CACHE = 2;

const DIX_MINUTES = 600;
const CINQ_MINUTES = 300;
const UN_JOUR = 86_400;
const SIX_HEURES = 21_600;
const UNE_SEMAINE = 604_800;

// --- Réponses ---------------------------------------------------------------------

/**
 * Sert `calcul()` depuis le cache. `null` = rien à montrer : 503, le front affiche « Réessayer ».
 * La clé porte la région, la langue et les revendeurs masqués, sauf pour ce qui n'en dépend pas.
 */
async function servir(ctx, nom, parties, ttl, calcul, { parLangue = true, parRegion = true, parExclus = true } = {}) {
  const distinctif = [
    ...parties,
    parRegion ? ctx.region : "",
    parLangue ? ctx.langue : "",
    parExclus ? ctx.exclusCle : "",
  ].join("\n");
  const cle = `v${VERSION_CACHE}/${nom}/${await empreinte(distinctif)}`;
  const texte = await memo(ctx, cle, ttl, async () => {
    const valeur = await calcul();
    return valeur === null ? null : JSON.stringify(valeur);
  });
  if (texte === null) {
    return fail(503, "indisponible", "Cette source ne répond pas pour l'instant. Réessaie dans une minute.");
  }
  return new Response(texte, { headers: { "content-type": "application/json; charset=utf-8" } });
}

/** Des entiers positifs séparés par des virgules, `max` au plus. */
function entiers(valeur, max) {
  return (valeur ?? "")
    .split(",")
    .filter((v) => /^\d{1,10}$/.test(v))
    .map(Number)
    .slice(0, max);
}

/** Des identifiants ITAD séparés par des virgules, sans doublon, triés, `max` au plus. */
function jeux(valeur, max) {
  const ids = (valeur ?? "")
    .split(",")
    .filter((v) => JEU.test(v))
    .map((v) => v.toLowerCase());
  return [...new Set(ids)].sort().slice(0, max);
}

/** Un entier positif borné ; `defaut` s'il est absent ou illisible. */
function nombre(valeur, max, defaut = 0) {
  return /^\d{1,10}$/.test(valeur ?? "") ? Math.min(Number(valeur), max) : defaut;
}

// --- Routes -----------------------------------------------------------------------

/** Routes sans segment variable : chacune reçoit le contexte et la query string. */
const ROUTES = {
  "/v1/home": (ctx) => servir(ctx, "home", [], DIX_MINUTES, () => home(ctx)),

  "/v1/shelf": (ctx, q) => {
    const nom = q.get("kind") ?? "";
    const tag = nombre(q.get("tag"), MAX_ID, null);
    if (!rayonValide(nom, tag)) return fail(400, "rayon_inconnu", "Ce rayon n'existe pas.");
    return servir(ctx, "shelf", [nom, tag ?? ""], DIX_MINUTES, () => shelf(ctx, nom, tag));
  },

  "/v1/deals": (ctx, q) => {
    const page = nombre(q.get("page"), MAX_PAGE);
    const tri = q.get("sort") ?? "featured";
    return servir(ctx, "deals", [page, triItad(tri)], DIX_MINUTES, () => deals(ctx, page, tri));
  },

  "/v1/tags": (ctx) =>
    servir(ctx, "tags", [], UN_JOUR, () => tagsBoutique(ctx), { parRegion: false, parExclus: false }),

  "/v1/browse": (ctx, q) => {
    const tags = entiers(q.get("tags"), MAX_TAGS_PARCOURS);
    const tri = valeurTri(q.get("sort") ?? "");
    if (tri === null) return fail(400, "tri_inconnu", "Ce tri n'existe pas.");
    const page = nombre(q.get("page"), MAX_PAGE);
    return servir(ctx, "browse", [[...tags].sort().join(), tri, page], DIX_MINUTES, () =>
      parcourir(ctx, tags, tri, page),
    );
  },

  "/v1/extras": (ctx, q) => {
    const appId = nombre(q.get("appId"), MAX_ID, null);
    if (appId === null) return fail(400, "jeu_inconnu", "Il manque l'identifiant du jeu.");
    const dlc = entiers(q.get("dlc"), MAX_DLC);
    const tags = entiers(q.get("tags"), MAX_TAGS);
    return servir(ctx, "extras", [appId, dlc.join(), tags.join()], DIX_MINUTES, () => extras(ctx, appId, dlc, tags));
  },

  "/v1/search": (ctx, q) => {
    const recherche = (q.get("q") ?? "").trim().slice(0, MAX_RECHERCHE);
    return servir(ctx, "search", [recherche.toLowerCase()], CINQ_MINUTES, () => search(ctx, recherche), {
      parLangue: false,
    });
  },

  "/v1/suggest": (ctx, q) => {
    const recherche = (q.get("q") ?? "").trim().slice(0, MAX_RECHERCHE);
    return servir(ctx, "suggest", [recherche.toLowerCase()], CINQ_MINUTES, () => suggest(ctx, recherche), {
      parLangue: false,
      parRegion: false,
      parExclus: false,
    });
  },

  // Enveloppé : « aucun lien sûr avec Steam » est une réponse, pas une panne.
  "/v1/owned": (ctx, q) => {
    const appId = nombre(q.get("appId"), MAX_ID, null);
    const titre = (q.get("titre") ?? "").trim().slice(0, MAX_TITRE);
    if (appId === null && !titre) return fail(400, "jeu_inconnu", "Il manque le jeu.");
    return servir(ctx, "owned", [appId ?? "", appId === null ? titre.toLowerCase() : ""], DIX_MINUTES, async () => {
      const appid = appId ?? (await lienSteam(ctx, titre));
      return { fiche: appid === null ? null : await fichePossede(ctx, appid) };
    }, { parExclus: false });
  },

  // Le descriptif IGDB : tout ce qu'on sait d'un jeu que Steam ne connaît pas (Riot, Ubisoft…).
  "/v1/meta": (ctx, q) => {
    const appId = nombre(q.get("appId"), MAX_ID, null);
    const titre = (q.get("titre") ?? "").trim().slice(0, MAX_TITRE);
    if (appId === null && !titre) return fail(400, "jeu_inconnu", "Il manque le jeu.");
    return servir(ctx, "meta", [appId ?? "", appId === null ? titre.toLowerCase() : ""], UN_JOUR, async () => ({
      meta: appId === null ? await metaTitre(ctx, titre) : await metaSteam(ctx, appId),
    }), { parRegion: false, parExclus: false });
  },

  // Les prix d'une wishlist : le front sait quels jeux, ce Worker ne sait que leurs prix.
  "/v1/prices": (ctx, q) => {
    const ids = jeux(q.get("ids"), MAX_PRIX);
    if (!ids.length) return json({ prices: {} });
    return servir(ctx, "prices", [ids.join()], DIX_MINUTES, () => prixWishlist(ctx, ids), { parLangue: false });
  },

  // Le calendrier des sorties de la wishlist : la sortie annoncée de chaque jeu, selon Steam.
  "/v1/releases": (ctx, q) => {
    const appids = [...new Set(entiers(q.get("appids"), MAX_SORTIES))].filter((a) => a > 0).sort((a, b) => a - b);
    if (!appids.length) return json({ releases: {} });
    return servir(ctx, "releases", [appids.join()], DIX_MINUTES, async () => {
      const parAppid = await sortiesOuPanne(ctx, appids);
      return parAppid ? { releases: Object.fromEntries(parAppid) } : null;
    }, { parExclus: false });
  },

  // Les abonnements (Game Pass…) des cartes affichées : le front regroupe, 200 jeux au plus.
  "/v1/subs": (ctx, q) => {
    const ids = jeux(q.get("ids"), MAX_ABONNEMENTS);
    if (!ids.length) return json({ subs: {} });
    return servir(ctx, "subs", [ids.join()], SIX_HEURES, () => abonnementsGroupes(ctx, ids), {
      parLangue: false,
      parExclus: false,
    });
  },

  // Les formules du Game Pass d'un jeu, pour l'encart de la fiche : demandées seulement quand le
  // comparateur l'a déjà dit dans le Game Pass. La clé porte le titre réduit à l'essentiel.
  "/v1/gamepass": (ctx, q) => {
    const titre = (q.get("titre") ?? "").trim().slice(0, MAX_TITRE_GAMEPASS);
    const cle = titreNormalise(titre);
    if (!cle) return json({ formules: [] });
    return servir(ctx, "gamepass", [cle], UN_JOUR, () => formulesGamePass(ctx, titre), {
      parLangue: false,
      parExclus: false,
    });
  },

  // L'adresse d'un jeu sur Instant Gaming, pour le bouton de la fiche. ⚠️ Une ADRESSE, jamais un
  // prix (accord avec IsThereAnyDeal) : d'où une semaine de cache, la règle des six heures ne
  // visant que les prix. Le front ne la demande que là où l'on paie en euros.
  "/v1/instant-gaming": (ctx, q) => {
    const titre = (q.get("titre") ?? "").trim().slice(0, MAX_TITRE);
    const appId = nombre(q.get("appId"), MAX_ID, null);
    if (!titre) return json({ lien: null });
    const nomSteam = async () => (appId === null ? null : ((await appdetails(ctx, appId))?.name?.trim() ?? null));
    return servir(ctx, "ig", [titre.toLowerCase(), appId ?? ""], UNE_SEMAINE, () => lienInstantGaming(ctx, titre, nomSteam), {
      parRegion: false,
      parExclus: false,
    });
  },

  "/v1/share": (ctx, q) => {
    const titre = (q.get("titre") ?? "").trim().slice(0, MAX_TITRE);
    if (!titre) return json({ lien: null });
    return servir(ctx, "share", [titre.toLowerCase()], UN_JOUR, async () => ({ lien: await lienPartage(ctx, titre) }), {
      parLangue: false,
      parRegion: false,
      parExclus: false,
    });
  },
};

/** Ce qu'un visiteur sans compte peut demander : la Boutique. Une route oubliée ici reste fermée. */
const OUVERTES = new Set([
  "/v1/home", "/v1/shelf", "/v1/deals", "/v1/tags", "/v1/browse", "/v1/extras", "/v1/search", "/v1/suggest",
  "/v1/subs", "/v1/gamepass", "/v1/share", "/v1/instant-gaming",
]);

/** Routes à segment variable, essayées dans l'ordre. Les motifs bornent ce qu'ils acceptent. */
const DYNAMIQUES = [
  {
    motif: /^\/v1\/game\/([^/]+)$/,
    ouverte: true,
    traiter: (ctx, q, id) => {
      if (!JEU.test(id)) return fail(400, "jeu_inconnu", "Cet identifiant de jeu n'est pas valable.");
      // Cinq minutes, et non dix : la mémoire commune du proxy a déjà les siennes (`proxy/src/memoire.js`).
      return servir(ctx, "game", [id.toLowerCase()], CINQ_MINUTES, () => game(ctx, id), { parExclus: false });
    },
  },
  {
    motif: /^\/v1\/players\/(\d{1,10})$/,
    traiter: (ctx, q, appid) =>
      servir(ctx, "players", [appid], CINQ_MINUTES, async () => ({ joueurs: await joueursEnCeMoment(ctx, Number(appid)) }), {
        parLangue: false,
        parRegion: false,
        parExclus: false,
      }),
  },
  {
    motif: /^\/v1\/id-for-steam\/(\d{1,10})$/,
    ouverte: true,
    traiter: (ctx, q, appid) =>
      servir(ctx, "id", [appid], UN_JOUR, async () => ({ id: await idPourSteam(ctx, Number(appid)) }), {
        parLangue: false,
        parRegion: false,
        parExclus: false,
      }),
  },
];

function trouverRoute(chemin) {
  if (Object.hasOwn(ROUTES, chemin)) return { traiter: ROUTES[chemin], ouverte: OUVERTES.has(chemin), params: [] };
  for (const { motif, traiter, ouverte = false } of DYNAMIQUES) {
    const m = chemin.match(motif);
    if (m) return { traiter, ouverte, params: m.slice(1) };
  }
  return null;
}

// --- Sessions ---------------------------------------------------------------------

/**
 * Sessions déjà vérifiées par ce processus : une lecture de base de moins à chaque requête. Une
 * session fermée continue donc de marcher ici cinq minutes au plus, ce qui est sans conséquence :
 * elle ne donne accès à rien de personnel.
 */
const SESSIONS = new Map();
const DUREE_SESSION_MS = 5 * 60_000;
const MAX_SESSIONS = 2_000;

/** Pour les tests : l'état de ce module survit d'un test à l'autre. */
export function oublierSessions() {
  SESSIONS.clear();
}

/**
 * Qui demande : `{ id }` pour un compte, `{ visite }` pour un visiteur passé par le contrôle anti-robot
 * (`server/src/visite.js`), `{ anonyme: true }` sans rien, ou après un laissez-passer qui ne vaut plus,
 * `{ refuse: true }` ou `{ panne: true }`.
 *
 * ⚠️ Un jeton de session périmé est un refus, pas un anonyme : c'est ce 401 qui apprend au front que la
 * session est finie.
 *
 * ⚠️ Une panne n'est pas un refus : répondre 401 quand `torii-api` est tombé déconnecterait
 * chaque visiteur qui passe à ce moment-là.
 */
async function quiDemande(request, env, ip) {
  const entete = request.headers.get("authorization");
  if (!entete) return { anonyme: true };
  const visiteur = entete.startsWith("Visite ");
  if ((!visiteur && !entete.startsWith("Bearer ")) || entete.length > 200) return { refuse: true };

  const cle = await empreinte(entete);
  const connue = SESSIONS.get(cle);
  if (connue && connue.jusqua > Date.now()) return connue.qui;

  let reponse;
  try {
    const headers = { authorization: entete };
    if (ip) headers["cf-connecting-ip"] = ip;
    reponse = await env.AUTH.fetch(`https://torii-api.topo-host.com/v1/${visiteur ? "visite" : "me"}`, { headers });
  } catch (e) {
    console.error("torii-api injoignable —", e);
    return { panne: true };
  }
  if (reponse.status === 401) {
    SESSIONS.delete(cle);
    return visiteur ? { anonyme: true } : { refuse: true };
  }
  const corps = reponse.ok ? await reponse.json().catch(() => null) : null;
  const id = visiteur ? corps?.visite : corps?.account?.id;
  if (typeof id !== "string") return { panne: true };

  const qui = visiteur ? { visite: id } : { id };
  if (SESSIONS.size >= MAX_SESSIONS) SESSIONS.clear();
  SESSIONS.set(cle, { qui, jusqua: Date.now() + DUREE_SESSION_MS });
  return qui;
}

// --- Le Worker --------------------------------------------------------------------

function trop(message) {
  return fail(429, "trop_de_requetes", message, { "retry-after": "60" });
}

/** Une requête, sans s'occuper du CORS. */
async function traiter(request, env, exec) {
  // Une erreur de configuration doit se voir tout de suite, pas produire un service sans limite.
  if (!env.RL_IP || !env.RL_COMPTE || !env.AUTH) {
    return fail(500, "mal_configure", "Le serveur n'est pas configuré.");
  }

  const url = new URL(request.url);
  const chemin = url.pathname.replace(/\/+$/, "") || "/";
  const ip = reseau(request.headers.get("cf-connecting-ip") || "local");

  if (!(await env.RL_IP.limit({ key: ip })).success) {
    return trop("Trop de requêtes depuis cette connexion. Réessaie dans une minute.");
  }
  if (chemin === "/" || chemin === "/v1") return json({ service: "torii-store", version: 1 });
  if (request.method !== "GET") return fail(405, "methode", "Cette route n'accepte que GET.");

  const route = trouverRoute(chemin);
  if (!route) return fail(404, "route_inconnue", "Cette route n'existe pas.");

  const qui = await quiDemande(request, env, request.headers.get("cf-connecting-ip"));
  if (qui.refuse || ((qui.anonyme || qui.visite) && !route.ouverte)) {
    return fail(401, "non_connecte", "Session expirée ou absente.");
  }
  // 🔑 Ce refus est ce qui tient les robots dehors : le contrôle de la page, lui, se contourne.
  if (qui.anonyme) return fail(403, "visite_requise", "Cette visite n'a pas passé la vérification anti-robot.");
  if (qui.panne) return fail(503, "indisponible", "Impossible de vérifier la session pour l'instant.");

  // Un visiteur compte deux fois : par connexion, et par laissez-passer si plusieurs se le partagent.
  for (const cle of qui.id ? [qui.id] : [`visiteur:${ip}`, `visite:${qui.visite}`]) {
    if (!(await env.RL_COMPTE.limit({ key: cle })).success) return trop("Trop de requêtes. Réessaie dans une minute.");
  }

  const ctx = lireContexte(request, env, exec);
  ctx.compte = qui.id ?? null;
  const reponse = await route.traiter(ctx, url.searchParams, ...route.params);
  // Une source n'a pas répondu : le front sait que ce qu'il affiche est incomplet.
  if (ctx.partiel) {
    reponse.headers.set("x-torii-partiel", "1");
    if (ctx.reprise) reponse.headers.set("x-torii-reprise", String(ctx.reprise));
  }
  return reponse;
}

/**
 * En-têtes CORS : seulement pour les pages listées dans `ORIGINES`.
 *
 * 🔑 Pas d'étoile, contrairement à `server/`. Une page tierce ne doit pas pouvoir utiliser ce
 * Worker depuis le navigateur de ses visiteurs : ce sont autant d'adresses IP différentes, et
 * c'est le quota du comparateur qui paierait.
 */
function enTetesCors(request, env) {
  const origine = request.headers.get("origin");
  const permises = (env.ORIGINES ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  if (!origine || !permises.includes(origine)) return { vary: "Origin" };
  return {
    vary: "Origin",
    "access-control-allow-origin": origine,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "authorization",
    "access-control-expose-headers": "x-torii-partiel, x-torii-reprise, retry-after",
    "access-control-max-age": "86400",
  };
}

export default {
  async fetch(request, env, exec) {
    const cors = enTetesCors(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    let reponse;
    try {
      reponse = await traiter(request, env, exec);
    } catch (e) {
      // Jamais de détail au client : une erreur décrirait l'intérieur du service.
      console.error(`${request.method} ${new URL(request.url).pathname} —`, e?.stack || e);
      reponse = fail(500, "erreur_serveur", "Une erreur est survenue côté serveur.");
    }
    for (const [nom, valeur] of Object.entries(cors)) reponse.headers.set(nom, valeur);
    return reponse;
  },
};
