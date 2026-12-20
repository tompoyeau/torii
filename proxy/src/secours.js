/**
 * Ce que le proxy garde d'IsThereAnyDeal, et ce qu'il répond quand ITAD refuse.
 *
 * À part de `worker.js` parce qu'un Worker ne doit exporter que son point d'entrée, et que les
 * tests (`npm test`) ont besoin du reste.
 */

const MINUTE = 60;
const HEURE = 3600;
const JOUR = 86400;

/**
 * Ce qu'on garde d'ITAD, par endpoint (secondes).
 *
 * `frais` : servi sans rappeler ITAD. Court pour ce qui porte des prix, long pour ce qui
 * décrit un jeu. ⚠️ Les questions sur une liste de jeux (prix, abonnements, appids) passent
 * d'abord par la mémoire commune, qui a ses propres durées (`memoire.js`) ; celles d'ici ne
 * servent que si elle est en panne.
 *
 * `secours` : la dernière réponse connue, servie SEULEMENT quand ITAD refuse ou ne répond pas
 * (voir `secours`). Elle part datée, pour que le client puisse dire de quand sont ses prix.
 *
 * 🔑 `games/lookup/v1` (appid Steam → jeu) N'ÉTAIT GARDÉ QUE 5 MINUTES, alors que la réponse
 * ne change pas. Les clients jusqu'à la 0.34.0 l'appellent UNE FOIS PAR JEU de la wishlist, à
 * chaque chargement : relevé sur deux semaines, ces salves de 80 requêtes faisaient l'essentiel
 * du trafic, et précédaient presque chaque refus d'ITAD.
 */
export const DUREES_ITAD = {
  "deals/v2": { frais: 10 * MINUTE, secours: 6 * HEURE }, // vitrine commune à tout le monde
  "games/prices/v3": { frais: 0, secours: 6 * HEURE },
  "games/overview/v2": { frais: 5 * MINUTE, secours: 6 * HEURE },
  "games/search/v1": { frais: HEURE, secours: JOUR },
  "games/info/v2": { frais: 6 * HEURE, secours: JOUR },
  "games/subs/v1": { frais: 6 * HEURE, secours: JOUR },
  "games/lookup/v1": { frais: 30 * JOUR, secours: 0 },
  "lookup/id/shop/61/v1": { frais: JOUR, secours: 7 * JOUR },
};

/** Un jeu qu'ITAD ne connaît pas encore vient souvent d'être annoncé : redemandé plus tôt. */
const LOOKUP_ABSENT = 6 * HEURE;

/** Durée de vie d'une réponse fraîche. Une correspondance introuvable se garde moins longtemps. */
export function dureeFraiche(endpoint, texte) {
  const { frais } = DUREES_ITAD[endpoint];
  if (endpoint !== "games/lookup/v1") return frais;
  return lireJson(texte)?.found === true ? frais : LOOKUP_ABSENT;
}

function lireJson(texte) {
  try {
    return JSON.parse(texte);
  } catch {
    return null;
  }
}

// --- La pause ---------------------------------------------------------------------

/**
 * 🔑 LA CLÉ ITAD EST UNE POUR TOUS LES JOUEURS. Après un refus, chaque appel de plus prolonge
 * la saturation pour tout le monde : plus rien ne part avant la fin annoncée par ITAD
 * (`Retry-After`, 60 s s'il n'en donne pas, borné).
 */
export const PAUSE_DEFAUT = 60;
const PAUSE_MIN = 10;
const PAUSE_MAX = 600;

/** Fin de la pause connue de ce processus (secondes Unix). */
let pauseJusqua = 0;

export const maintenant = () => Math.floor(Date.now() / 1000);

/** Pour les tests : l'état de ce module survit d'un test à l'autre. */
export function oublierEtat() {
  pauseJusqua = 0;
}

const clePause = (origin) => new Request(`${origin}/__cache/itad/pause`);

/**
 * Secondes de pause restantes, 0 sinon.
 *
 * ⚠️ Une variable ne suffit pas : Cloudflare fait tourner plusieurs processus. La pause est
 * donc aussi posée dans le cache, partagé par tout le centre de données.
 */
export async function pauseRestante(origin) {
  if (pauseJusqua <= maintenant()) {
    const marque = await caches.default.match(clePause(origin));
    if (marque) pauseJusqua = Number(await marque.text()) || 0;
  }
  return Math.max(0, pauseJusqua - maintenant());
}

/** Retient un refus d'ITAD et rend la durée de la pause. */
export function noterRefus(origin, ctx, resp, endpoint) {
  const annonce = Number.parseInt(resp.headers.get("retry-after") ?? "", 10);
  const duree = Math.min(Math.max(Number.isNaN(annonce) ? PAUSE_DEFAUT : annonce, PAUSE_MIN), PAUSE_MAX);
  pauseJusqua = maintenant() + duree;
  // Ce qu'ITAD dit de sa limite, pour `wrangler tail` : jamais la clé, qui est dans l'adresse.
  const limites = [...resp.headers].filter(([nom]) => /rate-?limit|retry-after/i.test(nom));
  console.warn(`ITAD refuse (429) ${endpoint} : pause de ${duree} s —`, JSON.stringify(limites));
  const marque = new Response(String(pauseJusqua), { headers: { "cache-control": `public, max-age=${duree}` } });
  ctx.waitUntil(caches.default.put(clePause(origin), marque));
  return duree;
}

/**
 * Le refus d'ITAD, relayé avec le vrai délai. Le texte diffère de `tropDeRequetes` : le client
 * s'en sert pour dire dans son journal qui a refusé (`origine_du_refus`, `metadata/store.rs`).
 *
 * `x-torii-reprise` dit en plus que la pause est tenue ICI : le client peut poser ses autres
 * questions, dont la réponse de secours existe peut-être, sans qu'aucune n'arrive chez ITAD.
 */
export function refusItad(attente) {
  return new Response("quota du comparateur atteint", {
    status: 429,
    headers: {
      "retry-after": String(attente),
      "x-torii-reprise": String(attente),
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

/** Les offres terminées depuis le relevé : une promo finie ne se montre pas, même en secours. */
export function sansOffresFinies(endpoint, texte, instant = Date.now()) {
  const finie = (offre) => {
    const fin = Date.parse(offre?.expiry ?? "");
    return !Number.isNaN(fin) && fin <= instant;
  };
  const donnees = lireJson(texte);
  if (endpoint === "games/prices/v3" && Array.isArray(donnees)) {
    for (const jeu of donnees) {
      if (Array.isArray(jeu?.deals)) jeu.deals = jeu.deals.filter((o) => !finie(o));
    }
    return JSON.stringify(donnees);
  }
  if (endpoint === "deals/v2" && Array.isArray(donnees?.list)) {
    donnees.list = donnees.list.filter((jeu) => !finie(jeu?.deal));
    return JSON.stringify(donnees);
  }
  return texte;
}

/**
 * La dernière réponse connue à cette question, ou `null`. Deux en-têtes la distinguent d'une
 * réponse fraîche :
 *   - `x-torii-releve`  : l'heure du relevé (secondes Unix) ;
 *   - `x-torii-reprise` : dans combien de secondes redemander.
 * Un client qui ne les connaît pas (0.34.0 et avant) affiche ces prix sans le dire : six heures
 * au plus, et pendant une pause de quelques minutes seulement, c'est mieux qu'une page vide.
 */
export async function secours(cle, endpoint, attente) {
  const garde = cle && (await caches.default.match(cle));
  if (!garde) return null;
  return reponseDeSecours(sansOffresFinies(endpoint, await garde.text()), garde.headers.get("x-torii-releve") ?? 0, attente);
}

export function reponseDeSecours(corps, releve, attente) {
  return new Response(corps, {
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-torii-releve": String(releve),
      "x-torii-reprise": String(attente),
    },
  });
}

/** Une liste d'ids dit la même chose dans n'importe quel ordre : une seule entrée de cache. */
export function corpsCanonique(corps) {
  const liste = lireJson(corps);
  return Array.isArray(liste) && liste.every((v) => typeof v === "string") ? [...liste].sort().join() : corps;
}
