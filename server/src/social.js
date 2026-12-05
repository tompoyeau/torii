/**
 * Torii — amis et présence.
 *
 * Deux principes qui expliquent la forme des routes :
 *
 * 1. **Un ami s'ajoute par code**, jamais par e-mail. Chercher quelqu'un par son
 *    adresse transformerait le service en annuaire : il suffirait de tester une liste
 *    d'adresses pour savoir qui utilise Torii. Le code d'ami se donne de la main à la
 *    main, et se régénère si on l'a trop diffusé.
 *
 * 2. **Publier sa présence renvoie celle des autres.** Faire de cet appel la lecture des
 *    amis divise par deux le trafic (une requête au lieu de deux), ce qui compte quand le
 *    forfait gratuit se mesure en requêtes/jour.
 *
 *    ⚠️ Corollaire à ne pas perdre de vue : le rythme du battement fixe **à la fois** la
 *    fraîcheur de ce qu'on publie et celle de ce qu'on lit. Le client le fait donc varier
 *    (30 s quand quelqu'un joue, 5 min quand personne n'est en ligne) et annonce au
 *    serveur la durée de rétention qui va avec — voir `PRESENCE_TTL` plus bas.
 */

import { body, clamp, fail, json, newFriendCode, now } from "./lib.js";
import { texteAffichable } from "./pseudo.js";

/**
 * Demandes d'ami nouvelles par compte et par jour (UTC).
 *
 * 🔑 Sans plafond, un compte pouvait inonder qui il voulait : inviter, se faire refuser,
 * réinviter aussitôt, à l'infini. Vingt par jour suffit largement à qui ajoute ses amis.
 */
const MAX_INVITATIONS_JOUR = 20;

/**
 * Refus répétés : au `REFUS_AVANT_PAUSE`-ième refus de la même personne, elle ne peut plus
 * redemander pendant `PAUSE_APRES_REFUS`. Les refus d'avant ne l'empêchent de rien : on
 * peut refuser par mégarde, ou trop tôt. Le compteur repart de zéro après la pause, et le
 * ménage oublie les refus de plus de `OUBLI_DES_REFUS` (cf. `auth.js`) : c'est « trois refus
 * en un mois », pas « trois refus dans une vie ».
 *
 * Pour couper court tout de suite, il y a le blocage (`block`).
 */
export const REFUS_AVANT_PAUSE = 3;
export const PAUSE_APRES_REFUS = 10 * 24 * 3600;
export const OUBLI_DES_REFUS = 30 * 24 * 3600;

const jourUtc = (instant = now()) => Math.floor(instant / 86400);

/**
 * Jusqu'à quand `refus` (la ligne de `refus_amis`, ou rien) interdit de redemander :
 * instant Unix, ou `null` si la demande peut partir.
 */
export function pauseApresRefus(refus, instant = now()) {
  if (!refus || refus.refus < REFUS_AVANT_PAUSE) return null;
  const fin = refus.refuse_at + PAUSE_APRES_REFUS;
  return fin > instant ? fin : null;
}

/**
 * Note qu'`addressee` a refusé la demande de `requester`. Un refus après une pause
 * écoulée (le compteur était au plafond) recommence à un.
 */
const noterRefus = (env, requester, addressee) =>
  env.DB.prepare(
    `INSERT INTO refus_amis (requester_id, addressee_id, refus, refuse_at) VALUES (?, ?, 1, ?)
     ON CONFLICT(requester_id, addressee_id) DO UPDATE SET
       refus = CASE WHEN refus >= ? THEN 1 ELSE refus + 1 END,
       refuse_at = excluded.refuse_at`,
  ).bind(requester, addressee, now(), REFUS_AVANT_PAUSE);

/** L'un des deux a-t-il bloqué l'autre ? Renvoie qui : `"moi"`, `"lui"` ou `null`. */
async function blocageEntre(env, moi, lui) {
  const { results } = await env.DB.prepare(
    `SELECT blocker_id FROM blocages
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`,
  )
    .bind(moi, lui, lui, moi)
    .all();
  if (!results?.length) return null;
  return results.some((r) => r.blocker_id === moi) ? "moi" : "lui";
}

/**
 * Durée de vie d'une présence, en secondes.
 *
 * 🔑 C'est le CLIENT qui la propose désormais (`ttl` dans le corps), parce que lui seul
 * connaît son rythme du moment : il bat toutes les 30 s quand quelqu'un joue, mais
 * seulement toutes les 5 minutes quand personne n'est en ligne — un battement toutes les
 * 30 s en permanence, c'est 2 880 requêtes par jour et par joueur contre 100 000 offertes
 * pour tout le service (cf. `cadence_pour` dans `social.rs`).
 *
 * Une valeur fixe ne peut pas convenir aux deux : à 90 s, un joueur au repos disparaîtrait
 * entre deux battements ; à 900 s, quelqu'un qui ferme Torii en pleine partie resterait
 * affiché « en jeu » pendant un quart d'heure. D'où une valeur proposée puis **bornée**.
 *
 * `PRESENCE_TTL` reste le défaut : c'est ce que reçoivent les versions déjà installées,
 * qui n'envoient pas ce champ. Leur comportement ne change pas d'un iota.
 */
const PRESENCE_TTL = 90;
const PRESENCE_TTL_MIN = 60;
const PRESENCE_TTL_MAX = 900;
/** Bornes d'un lot de SteamID envoyé pour la suggestion d'amis. */
const MAX_STEAM_IDS = 200;

const STATUSES = new Set(["in-game", "online", "away"]);

/* ── Amis ──────────────────────────────────────────────────────────────────── */

/**
 * Liste complète : amis (avec leur présence), demandes reçues, demandes envoyées.
 * Une seule requête SQL — c'est l'appel le plus fréquent du service.
 */
async function loadCircle(env, accountId) {
  const rows = await env.DB.prepare(
    `SELECT a.id, a.display_name, a.friend_code, f.state, f.requester_id,
            -- SteamID communiqué aux amis UNIQUEMENT si la personne s'est rendue
            -- découvrable : c'est ce qui permet de fusionner sa fiche Torii et sa fiche
            -- Steam dans une seule ligne côté client (avatar, dédoublonnage).
            CASE WHEN a.steam_discoverable = 1 THEN a.steam_id END AS steam_id,
            p.status, p.game_key, p.game_title, p.since
       FROM friendships f
       JOIN accounts a
         ON a.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       LEFT JOIN presence p ON p.account_id = a.id AND p.expires_at > ?
      WHERE f.requester_id = ? OR f.addressee_id = ?`,
  )
    .bind(accountId, now(), accountId, accountId)
    .all();

  const friends = [];
  const incoming = [];
  const outgoing = [];

  for (const r of rows.results || []) {
    const person = { id: r.id, displayName: r.display_name, steamId: r.steam_id || null };
    if (r.state === "accepted") {
      friends.push({
        ...person,
        // Pas de ligne de présence valide = la personne n'a pas Torii ouvert. On le dit
        // ainsi plutôt que « hors ligne », qui laisserait croire qu'elle ne joue pas.
        status: r.status || "offline",
        gameKey: r.game_key || null,
        gameTitle: r.game_title || null,
        since: r.since || null,
      });
    } else if (r.requester_id === accountId) {
      outgoing.push(person);
    } else {
      incoming.push(person);
    }
  }

  // En jeu d'abord, puis en ligne, puis absents, puis hors ligne ; alphabétique à égalité.
  const rank = (s) => ({ "in-game": 0, online: 1, away: 2 }[s] ?? 3);
  friends.sort((a, b) => rank(a.status) - rank(b.status) || a.displayName.localeCompare(b.displayName, "fr"));

  return { friends, incoming, outgoing };
}

/** `GET /v1/friends` */
export async function listFriends(request, env, session) {
  return json(await loadCircle(env, session.accountId));
}

/**
 * `POST /v1/friends/invite` — { friendCode } ou { accountId }.
 *
 * L'invitation par **identifiant** sert aux suggestions : on vient d'apprendre qu'un ami
 * Steam est sur Torii, on n'a pas son code sous la main. Ça n'ouvre aucune porte — un
 * identifiant fait 25 caractères tirés au hasard, et on ne l'obtient qu'en étant déjà lié
 * à la personne, ou via une suggestion, laquelle exige que vous vous soyez tous les deux
 * rendus découvrables.
 */
export async function invite(request, env, session) {
  const data = (await body(request)) || {};
  const code = clamp(data.friendCode, 16).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const accountId = clamp(data.accountId, 40);
  if (!accountId && code.length < 6) {
    return fail(400, "code_invalide", "Ce code d'ami n'est pas valide.");
  }

  const target = accountId
    ? await env.DB.prepare("SELECT id, display_name FROM accounts WHERE id = ?")
        .bind(accountId)
        .first()
    : await env.DB.prepare("SELECT id, display_name FROM accounts WHERE friend_code = ?")
        .bind(code)
        .first();
  if (!target) return fail(404, "introuvable", "Ce compte est introuvable.");
  if (target.id === session.accountId) {
    return fail(400, "soi_meme", "C'est ton propre code d'ami.");
  }
  // 🔑 Bloqué par la personne : pour lui, le compte n'existe pas. Lui dire « tu es
  // bloqué » l'inviterait à revenir sous un autre compte.
  const blocage = await blocageEntre(env, session.accountId, target.id);
  if (blocage === "lui") return fail(404, "introuvable", "Ce compte est introuvable.");
  if (blocage === "moi") {
    return fail(409, "bloque_par_moi", "Tu as bloqué ce compte. Débloque-le dans les réglages pour l'inviter.");
  }

  const existing = await env.DB.prepare(
    `SELECT state, requester_id FROM friendships
      WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
  )
    .bind(session.accountId, target.id, target.id, session.accountId)
    .first();

  if (existing?.state === "accepted") {
    return fail(409, "deja_ami", "Vous êtes déjà amis.");
  }
  // L'autre nous avait déjà invité : inviter en retour vaut acceptation.
  if (existing?.state === "pending" && existing.requester_id === target.id) {
    await env.DB.prepare(
      "UPDATE friendships SET state = 'accepted' WHERE requester_id = ? AND addressee_id = ?",
    )
      .bind(target.id, session.accountId)
      .run();
    return json({ ok: true, state: "accepted", friend: { id: target.id, displayName: target.display_name } });
  }
  if (existing?.state === "pending") {
    return fail(409, "deja_envoyee", "Ta demande est déjà partie ; il faut qu'elle soit acceptée.");
  }

  const refus = await env.DB.prepare(
    "SELECT refus, refuse_at FROM refus_amis WHERE requester_id = ? AND addressee_id = ?",
  )
    .bind(session.accountId, target.id)
    .first();
  const pause = pauseApresRefus(refus);
  if (pause) {
    return json(
      {
        error: "refusee_plusieurs_fois",
        message: "Cette personne a refusé tes demandes plusieurs fois. Réessaie dans quelques jours.",
        retryAt: pause,
      },
      429,
      { "retry-after": String(pause - now()) },
    );
  }
  const compteur = await env.DB.prepare("SELECT jour, envoyees FROM invitations_jour WHERE account_id = ?")
    .bind(session.accountId)
    .first();
  if (compteur?.jour === jourUtc() && compteur.envoyees >= MAX_INVITATIONS_JOUR) {
    return fail(429, "trop_d_invitations", "Tu as envoyé beaucoup de demandes d'ami aujourd'hui. Réessaie demain.");
  }

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO friendships (requester_id, addressee_id, state, created_at) VALUES (?, ?, 'pending', ?)",
    ).bind(session.accountId, target.id, now()),
    env.DB.prepare(
      `INSERT INTO invitations_jour (account_id, jour, envoyees) VALUES (?, ?, 1)
       ON CONFLICT(account_id) DO UPDATE SET
         envoyees = CASE WHEN jour = excluded.jour THEN envoyees + 1 ELSE 1 END,
         jour = excluded.jour`,
    ).bind(session.accountId, jourUtc()),
  ]);
  return json({ ok: true, state: "pending", friend: { id: target.id, displayName: target.display_name } });
}

/** `POST /v1/friends/respond` — { accountId, accept } : répond à une demande reçue. */
export async function respond(request, env, session) {
  const data = (await body(request)) || {};
  const from = clamp(data.accountId, 40);
  if (!from) return fail(400, "requete_invalide", "Demande introuvable.");

  const pending = await env.DB.prepare(
    "SELECT 1 FROM friendships WHERE requester_id = ? AND addressee_id = ? AND state = 'pending'",
  )
    .bind(from, session.accountId)
    .first();
  if (!pending) return fail(404, "introuvable", "Cette demande n'existe plus.");

  if (data.accept) {
    await env.DB.prepare(
      "UPDATE friendships SET state = 'accepted' WHERE requester_id = ? AND addressee_id = ?",
    )
      .bind(from, session.accountId)
      .run();
  } else {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ?").bind(
        from,
        session.accountId,
      ),
      noterRefus(env, from, session.accountId),
    ]);
  }
  return json({ ok: true });
}

/** `DELETE /v1/friends/{id}` — retire un ami ou annule une demande, dans les deux sens. */
export async function removeFriend(request, env, session, id) {
  // Supprimer une demande REÇUE, c'est la refuser : sans ça, ce chemin contournerait le
  // délai qui suit un refus.
  const recue = await env.DB.prepare(
    "SELECT 1 FROM friendships WHERE requester_id = ? AND addressee_id = ? AND state = 'pending'",
  )
    .bind(id, session.accountId)
    .first();
  if (recue) await noterRefus(env, id, session.accountId).run();
  await env.DB.prepare(
    `DELETE FROM friendships
      WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
  )
    .bind(session.accountId, id, id, session.accountId)
    .run();
  return json({ ok: true });
}

/**
 * `POST /v1/friends/block` — { accountId } : bloque quelqu'un.
 *
 * L'amitié et les demandes en cours entre les deux disparaissent, dans les deux sens. Le
 * compte bloqué ne peut plus inviter (son code d'ami mène à « introuvable »), ne voit plus
 * la personne dans ses suggestions, ni sa présence ni sa bibliothèque — réservées aux amis.
 * Il n'en est pas averti.
 */
export async function block(request, env, session) {
  const data = (await body(request)) || {};
  const id = clamp(data.accountId, 40);
  if (!id || id === session.accountId) return fail(400, "requete_invalide", "Demande introuvable.");
  const cible = await env.DB.prepare("SELECT id FROM accounts WHERE id = ?").bind(id).first();
  if (!cible) return fail(404, "introuvable", "Ce compte est introuvable.");

  const moi = session.accountId;
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM friendships
        WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    ).bind(moi, id, id, moi),
    env.DB.prepare(
      `DELETE FROM refus_amis
        WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    ).bind(moi, id, id, moi),
    env.DB.prepare(
      "INSERT INTO blocages (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    ).bind(moi, id, now()),
  ]);
  return json({ ok: true });
}

/** `GET /v1/friends/blocked` — les comptes que j'ai bloqués, pour pouvoir revenir dessus. */
export async function listBlocked(request, env, session) {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.display_name, b.created_at
       FROM blocages b JOIN accounts a ON a.id = b.blocked_id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC`,
  )
    .bind(session.accountId)
    .all();
  return json({
    blocked: (results || []).map((r) => ({ id: r.id, displayName: r.display_name, blockedAt: r.created_at })),
  });
}

/** `DELETE /v1/friends/blocked/{id}` — débloque. Rien d'autre ne revient : ni amitié ni demande. */
export async function unblock(request, env, session, id) {
  await env.DB.prepare("DELETE FROM blocages WHERE blocker_id = ? AND blocked_id = ?")
    .bind(session.accountId, id)
    .run();
  return json({ ok: true });
}

/** `POST /v1/friends/code` — régénère son code d'ami (l'ancien cesse aussitôt de marcher). */
export async function rotateCode(request, env, session) {
  const code = newFriendCode();
  await env.DB.prepare("UPDATE accounts SET friend_code = ? WHERE id = ?")
    .bind(code, session.accountId)
    .run();
  return json({ friendCode: code });
}

/**
 * `POST /v1/friends/suggestions` — { steamIds } : lesquels de ces joueurs Steam sont
 * déjà sur Torii ?
 *
 * 🔑 Réservé aux comptes qui se sont eux-mêmes rendus découvrables, et ne renvoie que
 * des comptes découvrables. Sans cette double condition, n'importe qui pourrait tester
 * une liste de SteamID pour cartographier les utilisateurs de Torii.
 */
export async function suggestions(request, env, session) {
  if (!session.account.steam_discoverable) {
    return fail(
      403,
      "decouverte_desactivee",
      "Active « visible par mes amis Steam » pour utiliser les suggestions.",
    );
  }
  const data = (await body(request)) || {};
  const ids = Array.isArray(data.steamIds)
    ? data.steamIds.filter((v) => typeof v === "string" && /^\d{17}$/.test(v)).slice(0, MAX_STEAM_IDS)
    : [];
  if (!ids.length) return json({ suggestions: [] });

  const marks = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `SELECT a.id, a.display_name, a.steam_id
       FROM accounts a
      WHERE a.steam_id IN (${marks})
        AND a.steam_discoverable = 1
        AND a.id <> ?
        AND NOT EXISTS (
          SELECT 1 FROM friendships f
           WHERE (f.requester_id = a.id AND f.addressee_id = ?)
              OR (f.addressee_id = a.id AND f.requester_id = ?)
        )
        -- Bloqué, dans un sens ou dans l'autre : on ne se croise plus.
        AND NOT EXISTS (
          SELECT 1 FROM blocages b
           WHERE (b.blocker_id = a.id AND b.blocked_id = ?)
              OR (b.blocked_id = a.id AND b.blocker_id = ?)
        )`,
  )
    .bind(...ids, session.accountId, session.accountId, session.accountId, session.accountId, session.accountId)
    .all();

  return json({
    suggestions: (rows.results || []).map((r) => ({
      id: r.id,
      displayName: r.display_name,
      steamId: r.steam_id,
    })),
  });
}

/* ── Présence ──────────────────────────────────────────────────────────────── */

/**
 * `PUT /v1/presence` — publie son état ET récupère celui de ses amis.
 *
 * Le client appelle ça toutes les 30 s. Comme la réponse contient le cercle complet,
 * un seul aller-retour suffit pour tenir la liste d'amis à jour.
 */
export async function publishPresence(request, env, session) {
  const data = (await body(request)) || {};
  const status = STATUSES.has(data.status) ? data.status : "online";
  // Montrés aux amis : sans caractères invisibles ni retournement du sens d'écriture.
  const gameKey = texteAffichable(data.gameKey, 80) || null;
  const gameTitle = texteAffichable(data.gameTitle, 120) || null;
  // Une date de début fournie par le client ne peut pas être dans le futur : les
  // horloges des machines dérivent, et un « depuis 3 h » erroné est très visible.
  const since = Number.isFinite(data.since) ? Math.min(Math.floor(data.since), now()) : null;
  // Bornée dans les deux sens : trop court, la personne clignote hors ligne entre deux
  // battements ; trop long, elle reste affichée « en jeu » après avoir fermé Torii.
  const ttl = Number.isFinite(data.ttl)
    ? Math.min(Math.max(Math.floor(data.ttl), PRESENCE_TTL_MIN), PRESENCE_TTL_MAX)
    : PRESENCE_TTL;

  await env.DB.prepare(
    `INSERT INTO presence (account_id, status, game_key, game_title, since, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(account_id) DO UPDATE SET
       status = excluded.status, game_key = excluded.game_key,
       game_title = excluded.game_title, since = excluded.since,
       expires_at = excluded.expires_at`,
  )
    .bind(session.accountId, status, gameKey, gameTitle, since, now() + ttl)
    .run();

  return json(await loadCircle(env, session.accountId));
}

/** `DELETE /v1/presence` — disparaître immédiatement (mode invisible, déconnexion). */
export async function clearPresence(request, env, session) {
  await env.DB.prepare("DELETE FROM presence WHERE account_id = ?").bind(session.accountId).run();
  return json({ ok: true });
}
