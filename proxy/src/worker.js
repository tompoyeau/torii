/**
 * Torii — mini-proxy IGDB + IsThereAnyDeal (archi Playnite).
 *
 * Deux services dont la clé ne peut pas être embarquée dans l'app distribuée :
 *   - IGDB : auth Twitch (Client-ID + token d'app). POST /<endpoint> (Apicalypse).
 *   - IsThereAnyDeal (ITAD) : clé d'API. GET/POST /itad/<endpoint>, la clé injectée ici.
 *
 * L'app Torii appelle ce Worker, jamais IGDB/ITAD directement.
 *
 * ## Ce Worker est public, et c'est ça qu'il faut avoir en tête
 *
 * Son URL part en clair dans chaque version installée : elle s'extrait du binaire en
 * quelques secondes. Aucun secret partagé ne peut donc distinguer Torii d'un script —
 * `PROXY_TOKEN` compris, puisqu'il faudrait l'embarquer lui aussi. Il ne reste que deux
 * défenses, et ce sont exactement les deux mises en place ici :
 *
 *   1. **le cache** — une réponse servie depuis le cache ne coûte ni appel IGDB, ni appel
 *      ITAD, ni token Twitch. C'est la meilleure des deux, parce qu'elle sert aussi les
 *      joueurs : tout le monde possède Fortnite, Minecraft ou Valorant, et la première
 *      personne qui les demande paie pour toutes les suivantes ;
 *   2. **une limite par IP** — elle borne ce qu'une seule source peut consommer, sans
 *      jamais gêner un lancement normal (l'app se throttle déjà à 300 ms par appel).
 *
 * ⚠️ L'enjeu n'est pas la facture — tout tient sur l'offre gratuite. C'est que Twitch
 * révoque l'application IGDB en cas d'abus : Torii perdrait d'un coup TOUTE sa métadonnée
 * descriptive, pour tout le monde, sans recours rapide. Et accessoirement que les 100 000
 * requêtes/jour de l'offre gratuite Workers, partagées avec `torii-api`, soient brûlées
 * par quelqu'un d'autre avant midi.
 *
 * ## Pas d'en-têtes CORS, et c'est volontaire
 *
 * Aucun client de Torii n'est un navigateur : tout part de Rust (`ureq`), et demain d'un
 * client mobile — ni l'un ni l'autre n'applique la politique d'origine. Annoncer
 * `Access-Control-Allow-Origin: *` n'aurait donc servi personne, sauf une page web tierce
 * qui aurait pu faire marteler ce proxy par le navigateur de ses visiteurs : autant
 * d'adresses IP différentes, donc autant de limites par IP contournées. Si un vrai client
 * web voit le jour un jour, ce sera une ligne à remettre — en connaissance de cause.
 *
 * Secrets Cloudflare (voir README) :
 *   - TWITCH_CLIENT_ID       : Client ID de l'app Twitch (IGDB)
 *   - TWITCH_CLIENT_SECRET   : Client Secret de l'app Twitch (IGDB)
 *   - ITAD_API_KEY           : clé d'API IsThereAnyDeal
 *   - PROXY_TOKEN (option)   : interrupteur d'urgence, cf. plus bas
 *
 * Bindings (wrangler.toml) : RL_TOTAL et RL_AMONT, les deux compteurs par IP ; RL_WEB, RL_COMPTE,
 * RL_VISITEURS et RL_VISITEUR, les parts de la version web ; MEMOIRE, la base des prix déjà
 * demandés, facultative (cf. `memoire.js`).
 */

import { reseau } from "../../server/src/quotas.js";
import {
  aRafraichir, decouper, estFraiche, lire, lireEntiere, lireQuestion, noterDemande, purger, recomposer, retenir,
  retenirEntiere,
} from "./memoire.js";
import {
  DUREES_ITAD, PAUSE_DEFAUT, corpsCanonique, dureeFraiche, maintenant, noterRefus, pauseRestante, refusItad,
  reponseDeSecours, sansOffresFinies, secours,
} from "./secours.js";

// Cache du token d'app Twitch, par isolate (les tokens durent ~60 jours).
let cachedToken = null; // { value, expiresAt }

async function getAppToken(env) {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) return cachedToken.value;
  const url =
    "https://id.twitch.tv/oauth2/token" +
    `?client_id=${encodeURIComponent(env.TWITCH_CLIENT_ID)}` +
    `&client_secret=${encodeURIComponent(env.TWITCH_CLIENT_SECRET)}` +
    "&grant_type=client_credentials";
  const r = await fetch(url, { method: "POST" });
  if (!r.ok) throw new Error(`twitch token ${r.status}: ${await r.text()}`);
  const j = await r.json();
  cachedToken = { value: j.access_token, expiresAt: now + j.expires_in * 1000 };
  return cachedToken.value;
}

// --- Ce qu'on accepte de relayer -------------------------------------------

/** Endpoints IGDB autorisés. Tout le reste est refusé, y compris ce qui existe chez IGDB. */
const IGDB_ALLOWED = new Set(["games", "external_games", "genres", "covers", "multiquery"]);

/**
 * Endpoints ITAD autorisés — liste relevée sur TOUTES les versions de `store.rs`, y
 * compris celles déjà installées chez les joueurs (`git log -p` sur le fichier).
 *
 * 🔑 Sans cette liste, `/itad/<n'importe quoi>` relayait la clé ITAD vers n'importe quel
 * endpoint de l'API, y compris ceux qui écrivent. Un allowlist ne coûte rien ici : le
 * client n'en appellera jamais d'autre sans qu'on touche à ce fichier.
 */
const ITAD_ALLOWED = new Set([
  "deals/v2",
  "games/search/v1",
  "games/info/v2",
  "games/overview/v2",
  "games/prices/v3",
  "games/lookup/v1",
  // Appids Steam → ids ITAD en un seul appel. `games/lookup/v1` (jeu par jeu) reste pour la
  // wishlist des versions jusqu'à la 0.34.0, et pour les jeux que Steam ne nomme pas.
  "lookup/id/shop/61/v1",
  // Abonnements d'une liste de jeux (Game Pass…), pour le bandeau des cartes de la Boutique
  // et l'encart de la fiche (`metadata/abonnements.rs`, `store/src/itad.js`).
  "games/subs/v1",
]);

/**
 * Une requête Apicalypse tient en quelques centaines d'octets ; le plus gros lot Steam
 * (400 appids) fait ~4 Ko. 16 Ko laisse de la marge et ferme la porte à l'idée d'utiliser
 * ce Worker comme tuyau.
 */
const MAX_CORPS = 16 * 1024;
const MAX_CHEMIN = 200;
/** La query string est recopiée telle quelle vers ITAD : elle se borne aussi. */
const MAX_QUERY = 512;

// --- Cache -----------------------------------------------------------------

/**
 * Durée de cache (secondes) par endpoint.
 *
 * IGDB décrit des jeux : un nom, un genre, une jaquette, une année. Ça ne bouge
 * pratiquement jamais, et le client garde de toute façon sa propre copie sur disque
 * (`igdb_meta_cache_v1.json`). Le cache d'ici sert donc à **mutualiser entre joueurs**,
 * pas à éviter des allers-retours au même joueur.
 *
 * Les durées d'ITAD sont dans `secours.js` : elles dépendent de ce que chaque endpoint décrit.
 */
const TTL_IGDB = { genres: 604800 /* 7 j */ };
const TTL_IGDB_DEFAUT = 86400; // 24 h

/**
 * Clé de cache pour une requête POST : la méthode interdit d'utiliser la requête telle
 * quelle, et le corps (la requête Apicalypse, ou la liste d'ids ITAD) est ce qui la
 * distingue. On fabrique donc une URL GET synthétique portant son empreinte.
 *
 * 🔑 Bâtie sur `origin` de la requête entrante : le cache de Cloudflare est cloisonné par
 * zone, une clé pointant ailleurs ne serait jamais relue. Le chemin `/__cache/…` ne
 * correspond à aucune route — s'il est appelé directement, il tombe sur un 405.
 */
async function cleDeCache(origin, prefixe, corps) {
  const octets = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(corps));
  const empreinte = [...new Uint8Array(octets)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return new Request(`${origin}/__cache/${prefixe}?q=${empreinte}`, { method: "GET" });
}

// --- Réponses --------------------------------------------------------------

function texte(status, message) {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * 429 avec `Retry-After`. Le client Rust le distingue d'une panne : il arrête sa passe de
 * métadonnées au lieu de brûler 200 appels de plus, et surtout il ne mémorise pas les
 * jeux concernés comme « absents d'IGDB » (cf. `metadata/igdb.rs`).
 */
function tropDeRequetes() {
  return new Response("trop de requêtes, réessaie dans une minute", {
    status: 429,
    headers: { "retry-after": "60", "content-type": "text/plain; charset=utf-8" },
  });
}

/** Corps de la requête, ou `null` s'il dépasse la borne. */
async function corpsBorne(request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_CORPS) return null;
  // Un envoi en `chunked` n'annonce aucune taille : on revérifie après lecture.
  const corps = await request.text();
  return corps.length > MAX_CORPS ? null : corps;
}

// --- Relais ----------------------------------------------------------------

/**
 * Relaye vers IGDB. POST uniquement (Apicalypse), endpoint sur liste blanche, réponse
 * mise en cache par empreinte de la requête.
 */
async function relaisIgdb(request, url, env, ctx, ip) {
  if (request.method !== "POST") return texte(405, "POST only");

  const endpoint = url.pathname.replace(/^\/+/, "");
  if (!IGDB_ALLOWED.has(endpoint)) return texte(403, `endpoint interdit: ${endpoint}`);

  const corps = await corpsBorne(request);
  if (corps === null) return texte(413, "requête trop longue");

  const cache = caches.default;
  const cle = await cleDeCache(url.origin, `igdb/${endpoint}`, corps);
  const garde = await cache.match(cle);
  if (garde) return garde;

  // 🔑 La limite ne se décompte qu'ici : une réponse servie par le cache ne coûte rien à
  // IGDB, donc rien ne justifie de la faire entrer dans le quota de qui la demande. Un
  // joueur au premier lancement croise surtout des jeux déjà demandés par d'autres ; un
  // script qui fabrique des requêtes inédites, lui, paie chacune des siennes.
  if (!(await env.RL_AMONT.limit({ key: ip })).success) return tropDeRequetes();

  let token;
  try {
    token = await getAppToken(env);
  } catch (e) {
    return texte(502, `auth error: ${e}`);
  }

  const resp = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
    method: "POST",
    headers: {
      "Client-ID": env.TWITCH_CLIENT_ID,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    body: corps,
  });

  const ttl = TTL_IGDB[endpoint] ?? TTL_IGDB_DEFAUT;
  const out = new Response(await resp.text(), {
    status: resp.status,
    headers: {
      "content-type": "application/json",
      "cache-control": resp.ok ? `public, max-age=${ttl}` : "no-store",
    },
  });
  // Seuls les succès sont mémorisés : une panne IGDB ne doit pas se figer pour 24 h.
  if (resp.ok) ctx.waitUntil(cache.put(cle, out.clone()));
  return out;
}

/**
 * Pose une question à ITAD, la clé injectée ici (en dernier, donc jamais dictée par le client).
 * Rend `{ status, texte }`, ou `{ echec, attente }` : la réponse à relayer faute de secours, et
 * dans combien de secondes redemander.
 */
async function interroger(env, ctx, origin, endpoint, parametres, corps) {
  const cible = new URL(`https://api.isthereanydeal.com/${endpoint}`);
  for (const [k, v] of parametres) cible.searchParams.set(k, v);
  cible.searchParams.set("key", env.ITAD_API_KEY);

  const init = { method: corps === null ? "GET" : "POST", headers: { Accept: "application/json" } };
  if (corps !== null) {
    init.headers["content-type"] = "application/json";
    init.body = corps;
  }

  let resp;
  let recu;
  try {
    resp = await fetch(cible, init);
    recu = await resp.text();
  } catch (e) {
    console.error(`ITAD injoignable : ${endpoint} —`, e?.message);
    return { attente: PAUSE_DEFAUT, echec: texte(502, "comparateur injoignable") };
  }
  if (resp.status === 429) {
    const attente = noterRefus(origin, ctx, resp, endpoint);
    return { attente, echec: refusItad(attente) };
  }
  if (resp.status >= 500) {
    return { attente: PAUSE_DEFAUT, echec: reponseItad(recu, 0, resp.status) };
  }
  return { status: resp.status, texte: recu };
}

function reponseItad(corps, ttl = 0, status = 200) {
  return new Response(corps, {
    status,
    headers: { "content-type": "application/json", "cache-control": ttl ? `public, max-age=${ttl}` : "no-store" },
  });
}

/**
 * Cette question peut-elle partir chez ITAD ? `null`, ou ce qu'il faut répondre à la place.
 *
 * 🔑 LES LIMITES SE COMPTENT ICI, juste avant l'appel : ce que la mémoire ou le cache savent ne
 * coûte rien à personne. La Boutique web (`store/`) dit pour qui elle demande (`x-torii-part` :
 * `visiteur`, ou l'identifiant d'un compte). Les visiteurs sans compte ont un plafond à eux, pour
 * ne jamais priver de prix ceux qui en ont un, ni l'application. ⚠️ N'importe qui peut envoyer cet
 * en-tête : il ne sait qu'ajouter des limites.
 */
async function refusDePasser(request, env, ip) {
  if (!(await env.RL_AMONT.limit({ key: ip })).success) return { echec: tropDeRequetes() };
  const part = request.headers.get("x-torii-part")?.slice(0, 80);
  if (!part) return null;
  const limites =
    part === "visiteur"
      ? [[env.RL_VISITEUR, ip], [env.RL_VISITEURS, "visiteurs"]]
      : [[env.RL_COMPTE, part], [env.RL_WEB, "web"]];
  // La part de chacun d'abord : au-delà, ses questions n'entament plus le plafond commun.
  for (const [limite, key] of limites) {
    if (!(await limite.limit({ key })).success) return { attente: PAUSE_DEFAUT, echec: refusItad(PAUSE_DEFAUT) };
  }
  return null;
}

/** Les jeux d'une question, depuis la mémoire commune et ITAD. `null` : la mémoire est en panne. */
async function parMemoire(question, request, url, env, ctx, ip) {
  const { endpoint, sorte, cles } = question;
  let su;
  try {
    su = await lire(env.MEMOIRE, question);
  } catch (e) {
    console.error("mémoire illisible —", e?.message);
    return null;
  }
  const { connus, reste } = su;
  const ensuite = (promesse) => ctx.waitUntil(promesse.catch((e) => console.error("mémoire non écrite —", e?.message)));
  ensuite(noterDemande(env.MEMOIRE, question, connus, reste));

  const t = maintenant();
  const frais = cles.filter((c) => connus.has(c) && estFraiche(sorte, connus.get(c), cles.length === 1, t));
  const morceaux = frais.map((c) => [c, connus.get(c).donnees]);
  const aDemander = cles.filter((c) => !frais.includes(c));
  if (!aDemander.length) return reponseItad(recomposer(question, morceaux));

  const pause = await pauseRestante(url.origin);
  let echec = pause > 0 ? { attente: pause, echec: refusItad(pause) } : await refusDePasser(request, env, ip);
  if (!echec) {
    const recu = await interroger(env, ctx, url.origin, endpoint, url.searchParams, JSON.stringify(aDemander));
    if (recu.echec) echec = recu;
    else {
      const lus = recu.status === 200 ? decouper({ sorte, cles: aDemander }, recu.texte) : null;
      if (!lus) return reponseItad(recu.texte, 0, recu.status);
      ensuite(retenir(env.MEMOIRE, question.genre, lus, reste));
      return reponseItad(recomposer(question, [...morceaux, ...[...lus].map(([c, l]) => [c, l.donnees])]));
    }
  }

  // ITAD refuse : ce qu'on savait, même un peu vieux, avec l'heure du plus ancien.
  const derniers = aDemander.filter((c) => connus.has(c) && t - connus.get(c).releve < sorte.secours);
  const assez = sorte.partiel ? derniers.length + frais.length > 0 : derniers.length === aDemander.length;
  if (!echec.attente || !assez) return echec.echec;
  const tout = [...morceaux, ...derniers.map((c) => [c, connus.get(c).donnees])];
  const releve = Math.min(...tout.map(([c]) => connus.get(c).releve));
  return reponseDeSecours(sansOffresFinies(endpoint, recomposer(question, tout)), releve, echec.attente);
}

/**
 * Relaye vers IsThereAnyDeal. `/itad/<endpoint>` devient `https://api.isthereanydeal.com/<endpoint>` ;
 * la query string est conservée.
 */
async function relaisItad(request, url, env, ctx, ip) {
  // Ce qui est autorisé se décide avant ce qui est configuré : sinon une clé manquante
  // répondrait « mal configuré » à une requête qui, de toute façon, était refusée.
  const endpoint = url.pathname.slice("/itad/".length).replace(/\/+$/, "");
  if (!ITAD_ALLOWED.has(endpoint)) return texte(403, `endpoint interdit: ${endpoint}`);

  if (!env.ITAD_API_KEY) return texte(500, "ITAD_API_KEY manquant côté serveur");

  const corps = request.method === "POST" ? await corpsBorne(request) : null;
  if (request.method === "POST" && corps === null) return texte(413, "requête trop longue");

  const question = env.MEMOIRE && corps !== null ? lireQuestion(endpoint, url, corps) : null;
  if (question) {
    const reponse = await parMemoire(question, request, url, env, ctx, ip);
    if (reponse) return reponse;
  }

  const cache = caches.default;
  const durees = DUREES_ITAD[endpoint];
  const empreinte = `${request.method} ${url.search}\n${corpsCanonique(corps ?? "")}`;
  // Les GET ont pour clé l'URL entrante telle quelle, sans la clé ITAD, qui n'est ajoutée
  // qu'en aval ; les POST, l'empreinte de leur query (le pays) et de leur corps.
  const cleFraiche = !durees.frais
    ? null
    : request.method === "GET"
      ? new Request(url.toString(), { method: "GET" })
      : await cleDeCache(url.origin, `itad/${endpoint}`, empreinte);
  if (cleFraiche) {
    const garde = await cache.match(cleFraiche);
    if (garde) return garde;
  }

  // Le cache est propre à chaque centre de données : un autre a peut-être déjà la réponse.
  const deja =
    env.MEMOIRE && corps === null
      ? await lireEntiere(env.MEMOIRE, endpoint, url).catch((e) => void console.error("mémoire illisible —", e?.message))
      : null;
  if (deja?.fraiche) {
    const out = reponseItad(deja.texte, dureeFraiche(endpoint, deja.texte));
    ctx.waitUntil(cache.put(cleFraiche, out.clone()));
    return out;
  }
  const cleSecours = durees.secours ? await cleDeCache(url.origin, `itad-secours/${endpoint}`, empreinte) : null;

  const attente = await pauseRestante(url.origin);
  const faute = async (delai) =>
    (await secours(cleSecours, endpoint, delai)) ?? (deja?.texte ? reponseDeSecours(deja.texte, deja.releve, delai) : null);
  if (attente > 0) return (await faute(attente)) ?? refusItad(attente);

  const recu =
    (await refusDePasser(request, env, ip)) ??
    (await interroger(env, ctx, url.origin, endpoint, url.searchParams, corps));
  if (recu.echec) return (recu.attente && (await faute(recu.attente))) || recu.echec;

  const ok = recu.status >= 200 && recu.status < 300;
  const ttl = cleFraiche && ok ? dureeFraiche(endpoint, recu.texte) : 0;
  const out = reponseItad(recu.texte, ttl, recu.status);
  if (ttl) ctx.waitUntil(cache.put(cleFraiche, out.clone()));
  if (cleSecours && ok) {
    const copie = reponseItad(recu.texte, durees.secours);
    copie.headers.set("x-torii-releve", String(maintenant()));
    ctx.waitUntil(cache.put(cleSecours, copie));
  }
  if (deja && ok) {
    ctx.waitUntil(
      retenirEntiere(env.MEMOIRE, deja, recu.texte).catch((e) => console.error("mémoire non écrite —", e?.message)),
    );
  }
  return out;
}

/** L'adresse publique de ce Worker : le cache (donc la pause) est rangé sous elle. */
const ADRESSE = "https://torii-igdb-proxy.toriiapp.workers.dev";

/** Redemande d'avance les prix des jeux les plus demandés (`crons`, wrangler.toml). */
async function rafraichir(env, ctx) {
  if (!env.MEMOIRE || !env.ITAD_API_KEY || (await pauseRestante(ADRESSE)) > 0) return;
  const { questions, reste } = await aRafraichir(env.MEMOIRE);
  let libre = reste;
  for (const question of questions) {
    if (question.cles.length + 1 > libre) return;
    const pays = question.genre.split("/")[1];
    const recu = await interroger(env, ctx, ADRESSE, question.endpoint, [["country", pays]], JSON.stringify(question.cles));
    if (recu.echec) return; // Les suivants échoueraient pareil, et prolongeraient la saturation.
    const lus = recu.status === 200 ? decouper(question, recu.texte) : null;
    if (!lus) return;
    await retenir(env.MEMOIRE, question.genre, lus, libre, false);
    libre -= lus.size + 1;
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    /**
     * Interrupteur d'urgence, pas une protection. Posé, il coupe le proxy pour tout ce qui
     * n'a pas le jeton — donc aussi pour toutes les versions de Torii déjà installées, qui
     * ne l'envoient pas. À n'utiliser que le jour où il faut fermer la porte en attendant
     * mieux. L'abus ordinaire, lui, est traité par le cache et les limites ci-dessous.
     */
    if (env.PROXY_TOKEN && request.headers.get("x-proxy-token") !== env.PROXY_TOKEN) {
      return texte(401, "unauthorized");
    }

    // Une erreur de configuration doit se voir tout de suite, pas produire un proxy
    // silencieusement grand ouvert — c'est exactement ce qui est arrivé à `PROXY_TOKEN`,
    // resté « optionnel » et jamais posé.
    if (["RL_TOTAL", "RL_AMONT", "RL_WEB", "RL_COMPTE", "RL_VISITEURS", "RL_VISITEUR"].some((l) => !env[l])) {
      return texte(503, "Worker mal configuré : limites absentes");
    }

    if (url.pathname.length > MAX_CHEMIN || url.search.length > MAX_QUERY) {
      return texte(414, "requête trop longue");
    }

    // `cf-connecting-ip` est posée par Cloudflare et ne peut pas être usurpée par le
    // client (une valeur envoyée par lui est écrasée). Absente en local (`wrangler dev`).
    // En IPv6, son préfixe : un abonné y a 2^64 adresses, les compter ne limiterait personne.
    const ip = reseau(request.headers.get("cf-connecting-ip") || "local");

    // Compteur grossier sur TOUTES les requêtes, cache compris : il protège le quota de
    // requêtes du compte Cloudflare, que `torii-api` partage avec ce Worker.
    if (!(await env.RL_TOTAL.limit({ key: ip })).success) return tropDeRequetes();

    if (url.pathname.startsWith("/itad/")) return relaisItad(request, url, env, ctx, ip);
    return relaisIgdb(request, url, env, ctx, ip);
  },

  async scheduled(evenement, env, ctx) {
    await rafraichir(env, ctx);
    const heure = new Date(evenement.scheduledTime);
    if (env.MEMOIRE && heure.getUTCHours() === 4 && heure.getUTCMinutes() < 15) await purger(env.MEMOIRE);
  },
};
