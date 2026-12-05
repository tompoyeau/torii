/**
 * Torii — la wishlist suit le compte : le même cœur sur le PC et sur le web.
 *
 * Deux listes, qui n'ont pas la même source :
 *
 * - **La wishlist Torii** (table `wishlist`) : les jeux suivis avec le cœur de la Boutique,
 *   Steam ou pas. Le compte en est la référence ; chaque appareil y écrit jeu par jeu
 *   (`PUT` / `DELETE`), et le PC réconcilie son fichier local avec elle (`wishlist_sync`).
 * - **La wishlist Steam** (table `wishlist_steam`) : une copie, déposée par le PC à chaque fois
 *   qu'il la lit. Le web ne peut pas la lire lui-même (la session Steam ne quitte jamais le PC) :
 *   il montre donc celle du dernier passage du PC, avec sa date.
 *
 * 🔑 Jeu par jeu, et pas la liste entière comme les revendeurs masqués : un cœur posé sur le
 * téléphone pendant que le PC en retire un autre ne doit pas effacer l'un des deux. Chaque
 * appel est rejouable sans effet de bord (ajout d'un jeu déjà là, retrait d'un jeu absent).
 *
 * Personne d'autre que le titulaire du compte ne lit ces listes : elles n'entrent ni dans
 * la bibliothèque partagée, ni dans la présence.
 */

import { body, clamp, fail, json, now } from "./lib.js";

/** Au-delà, c'est un client qui boucle, pas une envie. */
export const MAX_JEUX = 2_000;
/** Les plus grosses wishlists Steam tournent autour du millier de jeux. */
export const MAX_STEAM = 3_000;
const MAX_TITRE = 200;
const MAX_URL = 500;
const MAX_APPID = 4_294_967_295;
/** La copie Steam est la seule grosse requête de ce module : ~200 octets par jeu. */
const MAX_CORPS_STEAM = 1024 * 1024;

/** Identifiant ITAD d'un jeu (un uuid) : même alphabet que le motif de la route. */
export const ID_JEU = /^[0-9a-fA-F-]{8,40}$/;

/** Une URL d'image sûre à afficher, ou `null`. */
function image(valeur) {
  const url = clamp(valeur, MAX_URL);
  return /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null;
}

/** Un appid Steam plausible, ou `null`. */
function appid(valeur) {
  return Number.isInteger(valeur) && valeur > 0 && valeur <= MAX_APPID ? valeur : null;
}

/** Ce qu'on garde d'un jeu ajouté. `null` s'il n'a pas de titre : rien à afficher. */
export function normaliserJeu(donnees) {
  const title = clamp(donnees?.title, MAX_TITRE);
  if (!title) return null;
  return { title, coverUrl: image(donnees?.coverUrl), steamAppid: appid(donnees?.steamAppid) };
}

/**
 * La copie de la wishlist Steam : bornée, un jeu par appid, dans l'ordre reçu (celui des
 * priorités de Steam). Un jeu sans identifiant ITAD reste : il s'affiche, sans prix.
 */
export function normaliserSteam(liste) {
  const vus = new Set();
  const jeux = [];
  for (const brut of Array.isArray(liste) ? liste : []) {
    const appId = appid(brut?.appId);
    if (appId === null || vus.has(appId)) continue;
    vus.add(appId);
    const gameId = typeof brut?.gameId === "string" && ID_JEU.test(brut.gameId) ? brut.gameId.toLowerCase() : "";
    jeux.push({
      appId,
      gameId,
      title: clamp(brut?.title, MAX_TITRE),
      coverFallbackUrl: image(brut?.coverFallbackUrl),
    });
    if (jeux.length >= MAX_STEAM) break;
  }
  return jeux;
}

/** La copie stockée. Une colonne illisible ne doit pas priver quelqu'un de sa wishlist. */
function lireSteam(texte) {
  try {
    const liste = JSON.parse(texte || "[]");
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

/**
 * `GET /v1/me/wishlist` — les deux listes du compte.
 *
 * `accountId` voyage avec : le PC s'en sert pour savoir si l'état qu'il a retenu de la
 * dernière synchronisation concerne bien ce compte-là.
 */
export async function readWishlist(request, env, session) {
  const [jeux, steam] = await env.DB.batch([
    env.DB.prepare(
      `SELECT game_id, steam_appid, title, cover_url, added_at
         FROM wishlist WHERE account_id = ? ORDER BY added_at DESC, game_id`,
    ).bind(session.accountId),
    env.DB.prepare("SELECT items, updated_at FROM wishlist_steam WHERE account_id = ?").bind(session.accountId),
  ]);
  const copie = steam.results?.[0];
  return json({
    accountId: session.accountId,
    items: (jeux.results ?? []).map((r) => ({
      gameId: r.game_id,
      steamAppid: r.steam_appid ?? null,
      title: r.title,
      coverUrl: r.cover_url ?? null,
      addedAt: r.added_at,
    })),
    steam: copie ? { items: lireSteam(copie.items), updatedAt: copie.updated_at } : null,
  });
}

/**
 * `PUT /v1/me/wishlist/{id}` — ajoute un jeu (ou complète celui qui y est déjà).
 *
 * Un appid ou une jaquette déjà connus ne sont jamais effacés par un appareil qui ne les a
 * pas : le web ajoute souvent un jeu sans appid, que le PC retrouve ensuite.
 */
export async function addToWishlist(request, env, session, id) {
  const jeu = normaliserJeu(await body(request));
  if (!jeu) return fail(400, "requete_invalide", "Il manque le titre du jeu.");
  const gameId = id.toLowerCase();

  const deja = await env.DB.prepare(
    `SELECT COUNT(*) AS n, SUM(game_id = ?) AS present FROM wishlist WHERE account_id = ?`,
  )
    .bind(gameId, session.accountId)
    .first();
  if (!deja?.present && (deja?.n ?? 0) >= MAX_JEUX) {
    return fail(409, "wishlist_pleine", `Ta wishlist est pleine (${MAX_JEUX} jeux).`);
  }

  await env.DB.prepare(
    `INSERT INTO wishlist (account_id, game_id, steam_appid, title, cover_url, added_at)
       VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (account_id, game_id) DO UPDATE SET
       title = excluded.title,
       steam_appid = COALESCE(excluded.steam_appid, wishlist.steam_appid),
       cover_url = COALESCE(excluded.cover_url, wishlist.cover_url)`,
  )
    .bind(session.accountId, gameId, jeu.steamAppid, jeu.title, jeu.coverUrl, now())
    .run();
  return json({ ok: true });
}

/**
 * `DELETE /v1/me/wishlist/{id}` — retire un jeu.
 *
 * 🔑 Il quitte aussi la copie Steam : le PC qui applique ce retrait le retire de Steam, mais
 * ne redéposera la copie qu'à sa prochaine lecture de la wishlist. Sans ça, le jeu retiré
 * réapparaîtrait sur le web, par la copie, jusque-là.
 */
export async function removeFromWishlist(request, env, session, id) {
  const gameId = id.toLowerCase();
  const copie = await env.DB.prepare("SELECT items FROM wishlist_steam WHERE account_id = ?")
    .bind(session.accountId)
    .first();
  const avant = copie ? lireSteam(copie.items) : [];
  const apres = avant.filter((j) => j?.gameId !== gameId);

  const ordres = [
    env.DB.prepare("DELETE FROM wishlist WHERE account_id = ? AND game_id = ?").bind(session.accountId, gameId),
  ];
  if (apres.length !== avant.length) {
    ordres.push(
      env.DB.prepare("UPDATE wishlist_steam SET items = ? WHERE account_id = ?").bind(
        JSON.stringify(apres),
        session.accountId,
      ),
    );
  }
  await env.DB.batch(ordres);
  return json({ ok: true });
}

/** `PUT /v1/me/wishlist/steam` — la copie de la wishlist Steam, en entier, déposée par le PC. */
export async function setSteamWishlist(request, env, session) {
  const donnees = await body(request, MAX_CORPS_STEAM);
  if (!Array.isArray(donnees?.items)) {
    return fail(400, "requete_invalide", "Il manque la liste des jeux.");
  }
  const items = normaliserSteam(donnees.items);
  await env.DB.prepare(
    `INSERT INTO wishlist_steam (account_id, items, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET items = excluded.items, updated_at = excluded.updated_at`,
  )
    .bind(session.accountId, JSON.stringify(items), now())
    .run();
  return json({ count: items.length });
}
