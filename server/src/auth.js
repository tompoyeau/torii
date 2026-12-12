/**
 * Torii — comptes et connexion par **code à usage unique**.
 *
 * Aucun mot de passe n'existe dans ce service : on saisit son e-mail, on reçoit un code
 * à 6 chiffres, et la session qui en découle dure des mois. Conséquences voulues :
 *   * il n'y a rien à voler côté serveur (ni mot de passe, ni empreinte réutilisable) ;
 *   * la « récupération de compte » n'existe pas comme flux séparé — c'est la connexion ;
 *   * le même flux marchera tel quel sur mobile.
 */

import {
  body, clamp, fail, hash, hmac, json, looksLikeEmail, newFriendCode, newId,
  normalizeEmail, now, randomCode, randomToken, sameHash,
} from "./lib.js";
import { captchaValide, depuisUnePage } from "./captcha.js";
import { adresseJetable } from "./jetables.js";
import { forgetAllLibraries } from "./library.js";
import { clePseudo, DELAI_CHANGEMENT, pseudoParDefaut, verifierPseudo } from "./pseudo.js";
import { oublierJoursPasses, reserverCompte, reserverEnvoi } from "./quotas.js";
import { OUBLI_DES_REFUS } from "./social.js";

/** Les colonnes d'un compte que lisent `publicAccount` et les routes connectées. */
const COLONNES_COMPTE = `id, email, display_name, friend_code, steam_id, steam_discoverable, share_library,
       hidden_stores, display_name_changed_at`;

/** Validité d'un code de connexion. Assez court pour limiter la fenêtre d'attaque. */
const CODE_TTL = 10 * 60;
/** Délai minimal entre deux envois pour une même adresse (anti-spam et anti-abus). */
const RESEND_DELAY = 60;
/** Envois maximum par heure et par adresse, pour qu'on ne puisse pas inonder une boîte. */
const MAX_SENDS = 5;
const SEND_WINDOW = 3600;
/** Essais autorisés avant de brûler le code : 6 chiffres ne résistent qu'à ça près. */
const MAX_ATTEMPTS = 5;
/** Validité du laissez-passer d'inscription : le temps de choisir un pseudo, pas plus. */
const SIGNUP_TTL = 15 * 60;

/**
 * Codes faux tolérés par adresse sur `FENETRE_ECHECS`, tous codes confondus.
 *
 * 🔑 `MAX_ATTEMPTS` borne les essais d'UN code, mais on peut en redemander cinq par heure :
 * sans plafond global, c'étaient 600 essais par jour sur une adresse, soit une chance sur
 * 1 700 environ de deviner son code chaque jour. Dix échecs par jour la ramènent à une sur
 * cent mille. Au-delà, l'adresse ne reçoit plus de code jusqu'à la fin de la fenêtre.
 *
 * ⚠️ Le revers, assumé : quelqu'un qui connaît l'adresse peut la bloquer un jour en tapant
 * des codes faux. Il lui faut d'abord en faire envoyer, ce que la boîte visée voit passer.
 */
const MAX_ECHECS = 10;
const FENETRE_ECHECS = 24 * 3600;

/** L'adresse a-t-elle épuisé ses essais ? */
async function adresseBloquee(env, email) {
  const ligne = await env.DB.prepare("SELECT echecs, depuis FROM login_echecs WHERE email = ?")
    .bind(email)
    .first();
  return !!ligne && now() - ligne.depuis < FENETRE_ECHECS && ligne.echecs >= MAX_ECHECS;
}

/** Compte un code faux. La fenêtre repart de zéro une fois écoulée. */
async function noterEchec(env, email) {
  const instant = now();
  await env.DB.prepare(
    `INSERT INTO login_echecs (email, echecs, depuis) VALUES (?, 1, ?)
     ON CONFLICT(email) DO UPDATE SET
       echecs = CASE WHEN depuis < ? THEN 1 ELSE echecs + 1 END,
       depuis = CASE WHEN depuis < ? THEN excluded.depuis ELSE depuis END`,
  )
    .bind(email, instant, instant - FENETRE_ECHECS, instant - FENETRE_ECHECS)
    .run();
}

const ADRESSE_BLOQUEE = "Trop de codes faux pour cette adresse. Réessaie demain.";

/**
 * Durée de vie d'une session, comptée depuis la **dernière utilisation**.
 *
 * 🔑 Avant, un jeton valait à vie : rien ne regardait son âge, `last_seen_at` n'était
 * jamais mis à jour et aucune ligne n'était jamais supprimée. Un jeton dérobé ouvrait le
 * compte pour toujours, et la table ne faisait que grossir.
 *
 * Six mois d'INACTIVITÉ, pas six mois tout court : Torii bat le cœur toutes les 30 s, donc
 * quelqu'un qui s'en sert n'est jamais déconnecté. Ne tombent que les appareils
 * abandonnés — le PC revendu, la machine réinstallée.
 */
const SESSION_TTL = 180 * 24 * 3600;

/**
 * Fréquence de rafraîchissement de `last_seen_at`.
 *
 * ⚠️ SURTOUT PAS à chaque requête : le client bat le cœur toutes les 30 s, ce qui ferait
 * 2 880 écritures par jour et par appareil — l'offre gratuite D1 en donne 100 000 par
 * jour pour TOUT le service. Une écriture par appareil et par jour suffit à distinguer un
 * appareil vivant d'un appareil abandonné.
 */
const REFRESH_MIN = 24 * 3600;

function b64url(texte) {
  const octets = new TextEncoder().encode(texte);
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deb64url(texte) {
  const brut = atob(texte.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(brut, (c) => c.charCodeAt(0)));
}

/**
 * Laissez-passer d'inscription : `<adresse base64url>.<expiration>.<signature>`.
 *
 * 🔑 Ni table ni ligne à nettoyer : la signature au poivre du serveur suffit à prouver
 * que cette adresse vient d'être vérifiée ici. C'est tout l'objet de la manœuvre — tant
 * que le pseudo n'est pas choisi, RIEN n'existe en base.
 */
async function emettreLaissezPasser(email, env) {
  const charge = `${b64url(email)}.${now() + SIGNUP_TTL}`;
  return `${charge}.${await hmac(charge, env.PEPPER)}`;
}

/** Renvoie l'adresse portée par le laissez-passer, ou `null` s'il ne vaut rien. */
async function lireLaissezPasser(jeton, env) {
  const morceaux = String(jeton || "").split(".");
  if (morceaux.length !== 3) return null;
  const [adresse, expiration, signature] = morceaux;
  if (!/^\d+$/.test(expiration) || Number(expiration) < now()) return null;
  // ⚠️ Le passage de `hash` à `hmac` invalide les laissez-passer déjà émis. Ils vivent
  // 15 minutes : au pire, une inscription commencée juste avant le déploiement redemande
  // un code. Rien à migrer.
  if (!sameHash(await hmac(`${adresse}.${expiration}`, env.PEPPER), signature)) return null;
  try {
    const email = normalizeEmail(deb64url(adresse));
    return looksLikeEmail(email) ? email : null;
  } catch {
    return null;
  }
}

/**
 * `POST /v1/auth/request-code` — envoie un code à l'adresse donnée.
 *
 * 🔑 Répond **toujours** la même chose, que l'adresse ait un compte ou non : sinon
 * cette route devient un moyen de savoir qui est inscrit sur Torii. Seule exception, les
 * adresses jetables, refusées sauf si un compte existe déjà : leurs boîtes n'ont rien de privé.
 *
 * 🔑 L'ORDRE COMPTE. Les contrôles gratuits et l'anti-robot d'abord, les compteurs partagés par
 * tout le service en dernier : sinon des demandes refusées suffiraient à les vider.
 */
export async function requestCode(request, env) {
  const data = (await body(request)) || {};
  const email = normalizeEmail(data.email);
  if (!looksLikeEmail(email)) {
    return fail(400, "email_invalide", "Cette adresse e-mail n'est pas valide.");
  }

  const provenance = depuisUnePage(request) ? "web" : "appli";
  if (provenance === "web") {
    const ip = request.headers.get("cf-connecting-ip");
    if (!(await captchaValide(env, data.captcha, ip))) {
      return fail(403, "captcha_refuse", "La vérification anti-robot n'a pas abouti. Réessaie.");
    }
  }

  // Inutile d'envoyer un code qui serait refusé, quel qu'il soit. Ne révèle rien : le
  // blocage vaut pour une adresse, qu'elle ait un compte ou non.
  if (await adresseBloquee(env, email)) {
    return fail(429, "adresse_bloquee", ADRESSE_BLOQUEE);
  }

  if (adresseJetable(email) && !(await compteExiste(env, email))) {
    return fail(400, "adresse_jetable", "Torii n'accepte pas les adresses jetables : le jour où elles disparaissent, le compte est perdu.");
  }

  const existing = await env.DB.prepare(
    "SELECT sent_at, sends, window_start FROM login_codes WHERE email = ?",
  )
    .bind(email)
    .first();
  if (existing && now() - existing.sent_at < RESEND_DELAY) {
    return fail(429, "trop_frequent", "Un code vient d'être envoyé. Réessaie dans une minute.");
  }
  // Fenêtre glissante d'une heure : au-delà, l'adresse est mise au repos.
  const fresh = !existing || now() - existing.window_start > SEND_WINDOW;
  if (!fresh && existing.sends >= MAX_SENDS) {
    return fail(429, "trop_d_envois", "Trop de codes demandés. Réessaie dans une heure.");
  }

  // Une clé par provenance : une rafale sur le web ne doit pas faire attendre l'application.
  if (!(await env.RL_CODE_GLOBAL.limit({ key: provenance })).success) {
    const message = "Le service envoie trop de codes en ce moment. Réessaie dans une minute.";
    return json({ error: "trop_de_requetes", message }, 429, { "retry-after": "60" });
  }
  const refus = await reserverEnvoi(env, request, provenance);
  if (refus) return refus;

  const sends = fresh ? 1 : existing.sends + 1;
  const windowStart = fresh ? now() : existing.window_start;

  const code = randomCode();
  await env.DB.prepare(
    `INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at, sends, window_start)
     VALUES (?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       code_hash = excluded.code_hash, expires_at = excluded.expires_at,
       attempts = 0, sent_at = excluded.sent_at,
       sends = excluded.sends, window_start = excluded.window_start`,
  )
    .bind(email, await hash(code, env.PEPPER), now() + CODE_TTL, now(), sends, windowStart)
    .run();

  return await deliver(env, email, code, data.langue);
}

async function compteExiste(env, email) {
  return !!(await env.DB.prepare("SELECT 1 FROM accounts WHERE email = ?").bind(email).first());
}

/** Les mots du message, par langue. `duree` suit `CODE_TTL`. */
const MOTS_DU_CODE = {
  fr: {
    sujet: "ton code de connexion Torii",
    titre: "Ton code de connexion Torii :",
    duree: "Il est valable 10 minutes et ne sert qu'une fois.",
    doute: "Si tu n'as rien demandé, ignore ce message : personne ne peut se connecter sans ce code.",
  },
  en: {
    sujet: "your Torii sign-in code",
    titre: "Your Torii sign-in code:",
    duree: "It's valid for 10 minutes and works only once.",
    doute: "If you didn't ask for it, ignore this message: no one can sign in without this code.",
  },
};

/**
 * Corps du message, en texte et en HTML — les deux, pour le rendu et pour l'antispam.
 *
 * `langue` est celle de l'interface qui demande. Le français pour tout ce qui n'est pas « en » :
 * les versions de l'application qui ne la disent pas l'ont toujours reçu ainsi.
 */
function codeMessage(code, langue) {
  const mots = langue === "en" ? MOTS_DU_CODE.en : MOTS_DU_CODE.fr;
  return {
    subject: `${code} — ${mots.sujet}`,
    text: [`${mots.titre} ${code}`, "", mots.duree, mots.doute].join("\n"),
    html:
      `<p>${mots.titre}</p>` +
      `<p style="font-size:30px;font-weight:700;letter-spacing:.18em;margin:16px 0">${code}</p>` +
      `<p>${mots.duree}</p>` +
      `<p style="color:#666">${mots.doute}</p>`,
  };
}

/**
 * Achemine le code. Trois modes, choisis par la configuration présente — dans cet ordre :
 *
 *   1. **Resend** (`RESEND_API_KEY`) : envoi HTTP depuis le Worker. C'est la voie retenue,
 *      parce que l'envoi natif de Cloudflare exige le plan Workers payant.
 *   2. **Cloudflare Email Sending** (binding `EMAIL`) : gardé pour le jour où le plan
 *      change — décommenter `[[send_email]]` suffira alors à basculer.
 *   3. **développement** (`DEV_CODES=1`) : le code revient dans la réponse HTTP, ce qui
 *      permet de tester sans aucun service d'envoi. ⚠️ Jamais en production : il suffit
 *      alors de lire la réponse pour se connecter avec n'importe quelle adresse.
 */
async function deliver(env, email, code, langue) {
  const from = env.EMAIL_FROM || "torii@example.com";
  const msg = codeMessage(code, langue);

  if (env.RESEND_API_KEY) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from: `Torii <${from}>`, to: [email], ...msg }),
    });
    if (!r.ok) {
      // Le détail part dans les journaux, jamais au client : il contient l'adresse visée
      // et la raison exacte du refus.
      console.error("resend", r.status, await r.text());
      return fail(502, "envoi_impossible", "Impossible d'envoyer le code pour l'instant.");
    }
    return json({ ok: true, sent: true });
  }

  if (env.EMAIL) {
    await env.EMAIL.send({ to: email, from: { email: from, name: "Torii" }, ...msg });
    return json({ ok: true, sent: true });
  }

  if (env.DEV_CODES === "1") {
    return json({ ok: true, sent: false, devCode: code });
  }

  return fail(503, "email_indisponible", "L'envoi d'e-mails n'est pas configuré sur ce serveur.");
}

/**
 * `POST /v1/auth/verify` — échange { email, code } contre un jeton de session.
 * Crée le compte au passage s'il n'existe pas : première connexion = inscription.
 */
export async function verifyCode(request, env) {
  const data = (await body(request)) || {};
  const email = normalizeEmail(data.email);
  const code = clamp(data.code, 6);
  const device = clamp(data.device, 60) || "inconnu";
  if (!looksLikeEmail(email) || code.length !== 6) {
    return fail(400, "requete_invalide", "Adresse ou code manquant.");
  }

  const row = await env.DB.prepare(
    "SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?",
  )
    .bind(email)
    .first();
  if (!row || row.expires_at < now()) {
    return fail(400, "code_expire", "Ce code n'est plus valable. Demandes-en un nouveau.");
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    return fail(429, "trop_d_essais", "Trop d'essais. Demande un nouveau code.");
  }
  if (await adresseBloquee(env, email)) {
    return fail(429, "adresse_bloquee", ADRESSE_BLOQUEE);
  }
  if (!sameHash(await hash(code, env.PEPPER), row.code_hash)) {
    await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?")
      .bind(email)
      .run();
    await noterEchec(env, email);
    return fail(400, "code_incorrect", "Code incorrect.");
  }

  // Le code a servi : il disparaît immédiatement, il ne peut pas être rejoué. Les échecs
  // passés avec : c'est bien la personne.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
    env.DB.prepare("DELETE FROM login_echecs WHERE email = ?").bind(email),
  ]);

  let account = await env.DB.prepare(`SELECT ${COLONNES_COMPTE} FROM accounts WHERE email = ?`)
    .bind(email)
    .first();

  // Première connexion = inscription. Le client s'en sert pour proposer de choisir un
  // pseudo tout de suite, plutôt que de laisser le nom dérivé de l'adresse e-mail.
  const created = !account;

  // Une page qui ne demande pas l'inscription différée est une version web d'avant la création de
  // compte, restée ouverte dans un onglet : elle ne saurait pas faire choisir un pseudo. Le dire
  // ici ne révèle rien : pour arriver jusque-là, il a fallu lire le code reçu dans cette boîte.
  if (created && !data.deferProfile && depuisUnePage(request)) {
    return fail(403, "compte_inexistant", "Aucun compte Torii pour cette adresse. Recharge la page pour en créer un.");
  }

  // 🔑 Inscription différée, quand le client le demande. On ne crée rien ici : on renvoie
  // un laissez-passer, et le compte n'existera qu'une fois le pseudo choisi. Sans ça,
  // fermer la fenêtre au milieu laisse derrière soi un compte jamais terminé, portant un
  // pseudo tiré de l'adresse e-mail que personne n'a validé.
  //
  // ⚠️ Sans le drapeau : comportement d'avant, à l'identique. Les clients déjà installés
  // chez les joueurs continuent de s'inscrire comme ils l'ont toujours fait.
  if (created && data.deferProfile) {
    return json({
      created: true,
      needsProfile: true,
      signupToken: await emettreLaissezPasser(email, env),
    });
  }

  if (!account) {
    const refus = await reserverCompte(env, request);
    if (refus) return refus;
    // Ancien client, qui ne demande pas de pseudo : un nom neutre (cf. `pseudoParDefaut`),
    // que le premier changement, libre, remplacera.
    account = await creerCompte(env, email, () => pseudoParDefaut());
    if (!account) throw new Error("trois pseudos par défaut déjà pris de suite");
  }

  const token = await ouvrirSession(env, account.id, device);
  return json({ token, created, account: publicAccount(account) });
}

/** Le pseudo est-il pris par un autre compte que `sauf` ? */
async function pseudoPris(env, cle, sauf = "") {
  return !!(await env.DB.prepare("SELECT 1 FROM accounts WHERE display_name_key = ? AND id <> ?")
    .bind(cle, sauf)
    .first());
}

const estDoublonDePseudo = (e) => String(e).includes("display_name_key");
const PSEUDO_PRIS = "Ce pseudo est déjà pris. Choisis-en un autre.";

/**
 * Crée un compte. `pseudo()` fournit le pseudo, déjà vérifié ; il est rappelé si l'index
 * d'unicité refuse le premier — ce qui n'arrive qu'au pseudo tiré au hasard d'un ancien
 * client, celui de l'inscription ayant été contrôlé juste avant. Renvoie `null` si le
 * pseudo est pris.
 */
async function creerCompte(env, email, pseudo, essais = 3) {
  for (let i = 0; i < essais; i++) {
    const nom = pseudo();
    const account = {
      id: newId(),
      email,
      display_name: nom,
      friend_code: newFriendCode(),
      steam_id: null,
      steam_discoverable: 0,
      share_library: 0,
      display_name_changed_at: null,
    };
    try {
      await env.DB.prepare(
        `INSERT INTO accounts (id, email, display_name, display_name_key, friend_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(account.id, account.email, nom, clePseudo(nom), account.friend_code, now())
        .run();
      return account;
    } catch (e) {
      if (!estDoublonDePseudo(e)) throw e;
    }
  }
  return null;
}

/**
 * Ouvre une session et renvoie le jeton en clair — la seule et unique fois où il existe
 * ailleurs que chez le client. En base, seule son empreinte est conservée.
 *
 * `id` est un identifiant public, distinct de l'empreinte : c'est lui qu'on montre dans
 * la liste des appareils et qu'on cite pour en révoquer un. L'empreinte, elle, ne sort
 * jamais du serveur — c'est la clé qui déverrouille le compte.
 */
async function ouvrirSession(env, accountId, device) {
  const token = randomToken();
  await env.DB.prepare(
    `INSERT INTO sessions (id, token_hash, account_id, device, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(newId(), await hash(token, env.PEPPER), accountId, device, now(), now())
    .run();
  return token;
}

/**
 * `POST /v1/auth/signup` — { signupToken, displayName } : crée enfin le compte.
 *
 * C'est le SEUL endroit où naît un compte en inscription différée. Pas de pseudo, pas de
 * compte : c'est exactement la garantie demandée côté application.
 */
export async function signup(request, env) {
  const data = (await body(request)) || {};
  const device = clamp(data.device, 60) || "inconnu";
  const verdict = verifierPseudo(data.displayName);
  if (!verdict.ok) return fail(400, verdict.code, verdict.message);

  const email = await lireLaissezPasser(data.signupToken, env);
  if (!email) {
    return fail(400, "inscription_expiree", "Cette inscription a expiré. Recommence depuis ton adresse.");
  }

  // Un laissez-passer rejoué, ou deux fenêtres ouvertes en même temps : le compte déjà
  // créé l'emporte, et on se contente d'ouvrir une session dessus. Jamais de doublon.
  let account = await env.DB.prepare(`SELECT ${COLONNES_COMPTE} FROM accounts WHERE email = ?`)
    .bind(email)
    .first();
  const created = !account;

  if (!account) {
    if (await pseudoPris(env, verdict.cle)) return fail(409, "pseudo_pris", PSEUDO_PRIS);
    const refus = await reserverCompte(env, request);
    if (refus) return refus;
    // L'index d'unicité tranche la course que le contrôle ci-dessus ne voit pas.
    account = await creerCompte(env, email, () => verdict.pseudo, 1);
    if (!account) return fail(409, "pseudo_pris", PSEUDO_PRIS);
  }

  const token = await ouvrirSession(env, account.id, device);
  return json({ token, created, account: publicAccount(account) });
}

/**
 * `DELETE /v1/me` — supprime le compte et tout ce qui s'y rattache.
 *
 * 🔑 Suppression explicite table par table, plutôt que de s'en remettre au
 * `ON DELETE CASCADE` du schéma : si les clés étrangères ne sont pas appliquées — ce qui
 * ne se voit pas, ça ne lève aucune erreur — on laisserait derrière soi des amitiés vers
 * un compte disparu et un code de connexion encore valable pour cette adresse. La cascade
 * reste en place, mais comme filet, pas comme mécanisme.
 *
 * `batch()` s'exécute en transaction : tout part, ou rien ne part.
 */
export async function deleteMe(request, env, session) {
  const id = session.accountId;
  const email = session.account.email;

  // 🔑 R2 d'abord, et hors de la transaction : les lignes d'index sont la seule carte qui
  // mène aux objets. Effacer le compte avant eux laisserait des bibliothèques dans le
  // bucket sans plus rien pour les désigner. Si R2 refuse, l'appel échoue ici et la
  // suppression se rejoue — mieux qu'un compte effacé dont les données survivent.
  await forgetAllLibraries(env, id);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM presence WHERE account_id = ?").bind(id),
    env.DB.prepare("DELETE FROM wishlist WHERE account_id = ?").bind(id),
    env.DB.prepare("DELETE FROM wishlist_steam WHERE account_id = ?").bind(id),
    env.DB.prepare("DELETE FROM hors_launcher WHERE account_id = ?").bind(id),
    // Les deux sens : une amitié est une seule ligne, orientée par qui a demandé.
    env.DB.prepare("DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM refus_amis WHERE requester_id = ? OR addressee_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM blocages WHERE blocker_id = ? OR blocked_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM invitations_jour WHERE account_id = ?").bind(id),
    env.DB.prepare("DELETE FROM login_echecs WHERE email = ?").bind(email),
    // Toutes les sessions, pas seulement celle-ci : les autres appareils doivent tomber.
    env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id),
    // Un code en cours de route ne doit pas ressusciter l'adresse.
    env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
    env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

/** `POST /v1/auth/logout` — révoque la session courante (les autres appareils restent connectés). */
export async function logout(request, env, session) {
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(session.tokenHash).run();
  return json({ ok: true });
}

/**
 * `GET /v1/sessions` — les appareils connectés à ce compte.
 *
 * 🔑 Sans cette liste, une session ouverte est invisible : impossible de savoir qu'un
 * ancien PC est encore connecté, donc impossible de le déconnecter. C'est la moitié
 * visible de l'expiration — l'une sans l'autre ne fait qu'à moitié le travail.
 *
 * Ne sort jamais `token_hash` : l'identifiant public suffit à désigner un appareil.
 */
export async function listSessions(request, env, session) {
  const rows = await env.DB.prepare(
    `SELECT id, token_hash, device, created_at, last_seen_at
       FROM sessions WHERE account_id = ? ORDER BY last_seen_at DESC`,
  )
    .bind(session.accountId)
    .all();

  return json({
    sessions: (rows.results || []).map((r) => ({
      id: r.id,
      device: r.device || "inconnu",
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at,
      // Marquer l'appareil courant évite le seul faux pas possible de cet écran : se
      // déconnecter soi-même en croyant fermer une autre machine.
      current: r.token_hash === session.tokenHash,
    })),
  });
}

/**
 * `DELETE /v1/sessions/{id}` — déconnecte un appareil.
 *
 * Le `account_id` de la clause est ce qui empêche de fermer la session de quelqu'un
 * d'autre en devinant un identifiant : sans lui, l'`id` seul suffirait.
 */
export async function revokeSession(request, env, session, id) {
  await env.DB.prepare("DELETE FROM sessions WHERE id = ? AND account_id = ?")
    .bind(id, session.accountId)
    .run();
  return json({ ok: true });
}

/**
 * `DELETE /v1/sessions` — déconnecte tous les AUTRES appareils, jamais celui-ci.
 *
 * C'est le geste à faire quand on soupçonne qu'un jeton a fuité : il coupe tout d'un coup
 * sans obliger à se reconnecter là où on est en train d'agir.
 */
export async function revokeOtherSessions(request, env, session) {
  await env.DB.prepare("DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?")
    .bind(session.accountId, session.tokenHash)
    .run();
  return json({ ok: true });
}

/**
 * Ménage nocturne (déclencheur cron, cf. `index.js`).
 *
 * 🔑 Deux tables ne se vidaient jamais toutes seules : `login_codes` gardait une ligne par
 * adresse ayant demandé un code — une liste d'e-mails qui ne fait que grandir, y compris
 * pour des adresses qui ne se sont jamais connectées — et `sessions` gardait tout jeton
 * jamais utilisé pour se déconnecter. À grande échelle, ce sont les deux seules tables
 * dont la taille ne dépend pas du nombre de comptes mais du nombre de tentatives.
 *
 * `presence` n'est purgée qu'au bout d'un mois : c'est une ligne par compte, réécrite au
 * même endroit, donc elle ne croît pas. La supprimer plus tôt coûterait une écriture pour
 * la recréer au retour de la personne.
 */
export async function menage(env) {
  const instant = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_codes WHERE expires_at < ?").bind(instant - 3600),
    env.DB.prepare("DELETE FROM sessions WHERE last_seen_at < ?").bind(instant - SESSION_TTL),
    env.DB.prepare("DELETE FROM presence WHERE expires_at < ?").bind(instant - 30 * 24 * 3600),
    env.DB.prepare("DELETE FROM login_echecs WHERE depuis < ?").bind(instant - FENETRE_ECHECS),
    env.DB.prepare("DELETE FROM refus_amis WHERE refuse_at < ?").bind(instant - OUBLI_DES_REFUS),
    env.DB.prepare("DELETE FROM invitations_jour WHERE jour < ?").bind(Math.floor(instant / 86400)),
    oublierJoursPasses(env),
  ]);
}

/**
 * Pose la clé d'unicité des pseudos qui n'en ont pas encore : ceux d'avant la migration
 * 0009. Elle se calcule en JavaScript, pas en SQL — d'où ce rattrapage au passage du cron
 * plutôt que dans la migration.
 *
 * 🔑 Deux comptes qui portaient déjà le même pseudo gardent tous deux le leur : on ne
 * renomme personne d'autorité. Le second reçoit une clé propre à son compte (`ancien:<id>`),
 * qui ne gêne personne et ne sera plus jamais recalculée ; il devra choisir un pseudo libre
 * à son prochain changement. Même chose pour un ancien pseudo sans aucune lettre.
 */
export async function remplirClesPseudos(env, lot = 500) {
  const { results } = await env.DB.prepare(
    "SELECT id, display_name FROM accounts WHERE display_name_key IS NULL LIMIT ?",
  )
    .bind(lot)
    .all();
  for (const { id, display_name: nom } of results || []) {
    const cle = clePseudo(nom || "");
    const poser = (valeur) =>
      env.DB.prepare("UPDATE accounts SET display_name_key = ? WHERE id = ? AND display_name_key IS NULL")
        .bind(valeur, id)
        .run();
    try {
      await poser(cle || `ancien:${id}`);
    } catch (e) {
      if (!estDoublonDePseudo(e)) throw e;
      await poser(`ancien:${id}`);
    }
  }
}

/**
 * Résout l'en-tête `Authorization: Bearer …` en session. Renvoie `null` si le jeton est
 * absent ou inconnu — l'appelant décide alors du code d'erreur.
 */
export async function authenticate(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const tokenHash = await hash(token, env.PEPPER);
  const row = await env.DB.prepare(
    `SELECT s.token_hash, s.account_id, s.last_seen_at, a.id, a.email, a.display_name,
            a.friend_code, a.steam_id, a.steam_discoverable, a.share_library, a.hidden_stores,
            a.display_name_changed_at
       FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first();
  if (!row) return null;

  // Session dormante depuis trop longtemps : elle tombe, et la ligne part avec elle
  // plutôt que d'attendre le ménage nocturne — c'est le moment où on sait qu'elle est
  // morte, et c'est une écriture qui n'arrivera qu'une fois.
  if (now() - row.last_seen_at > SESSION_TTL) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }

  // Marque l'appareil vivant, au plus une fois par jour (cf. REFRESH_MIN).
  if (now() - row.last_seen_at > REFRESH_MIN) {
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?")
      .bind(now(), tokenHash)
      .run();
  }

  return { tokenHash, accountId: row.account_id, account: row };
}

/** `GET /v1/me` — le compte connecté. */
export async function me(request, env, session) {
  return json({ account: publicAccount(session.account) });
}

/**
 * `PATCH /v1/me` — nom affiché, SteamID, découvrabilité.
 *
 * Le SteamID sert à retrouver ses amis Steam déjà sur Torii ; `steamDiscoverable`
 * contrôle si les autres peuvent nous trouver ainsi. Les deux côtés doivent l'avoir
 * activé pour qu'une suggestion apparaisse (cf. `suggestions` dans social.js).
 */
export async function updateMe(request, env, session) {
  // ⚠️ Ici, et pas ailleurs, il faut distinguer « corps vide » de « corps illisible » :
  // les autres routes finissent de toute façon en 400 faute du champ attendu, alors que
  // celle-ci répondrait 200 avec le compte inchangé — un appel refusé qui a l'air d'avoir
  // réussi. C'est le cas d'un corps trop gros, écarté sans être lu (cf. `body`).
  const data = await body(request);
  if (!data || typeof data !== "object") {
    return fail(400, "requete_invalide", "Corps de requête absent, illisible ou trop gros.");
  }
  const patch = [];
  const values = [];

  if (typeof data.displayName === "string") {
    const verdict = verifierPseudo(data.displayName);
    if (!verdict.ok) return fail(400, verdict.code, verdict.message);
    // Renvoyer le pseudo qu'on porte déjà ne change rien, et ne coûte pas le changement du
    // mois : les clients envoient le profil entier, pseudo compris.
    if (verdict.pseudo !== session.account.display_name) {
      // 🔑 Contrôlé ICI, pas dans l'application : un ancien Torii ou un script passerait à
      // côté d'une règle qui ne vivrait que dans l'interface.
      const libre = prochainChangement(session.account.display_name_changed_at);
      if (libre) {
        return json(
          { error: "pseudo_trop_tot", message: PSEUDO_TROP_TOT, changeableAt: libre },
          429,
          { "retry-after": String(libre - now()) },
        );
      }
      if (await pseudoPris(env, verdict.cle, session.accountId)) {
        return fail(409, "pseudo_pris", PSEUDO_PRIS);
      }
      patch.push("display_name = ?", "display_name_key = ?", "display_name_changed_at = ?");
      values.push(verdict.pseudo, verdict.cle, now());
    }
  }
  if ("steamId" in data) {
    const steamId = clamp(data.steamId, 20);
    if (steamId && !/^\d{17}$/.test(steamId)) {
      return fail(400, "steamid_invalide", "Un SteamID compte 17 chiffres.");
    }
    // 🔑 Un compte Steam ne se relie qu'à un seul compte Torii. Sans ça, la même personne
    // apparaît deux fois chez ses amis — dont une ligne inerte — et n'importe qui peut
    // rattacher à son compte le SteamID d'un autre pour en porter l'avatar.
    if (steamId) {
      const pris = await env.DB.prepare(
        "SELECT id FROM accounts WHERE steam_id = ? AND id <> ?",
      )
        .bind(steamId, session.accountId)
        .first();
      if (pris) {
        return fail(
          409,
          "steam_deja_lie",
          "Ce compte Steam est déjà relié à un autre compte Torii. Délie-le depuis ce compte avant de le rattacher ici.",
        );
      }
    }
    patch.push("steam_id = ?");
    values.push(steamId || null);
  }
  if ("steamDiscoverable" in data) {
    patch.push("steam_discoverable = ?");
    values.push(data.steamDiscoverable ? 1 : 0);
  }
  // Éteindre le partage ne supprime rien : la bibliothèque reste disponible pour les
  // propres appareils de la personne, elle cesse seulement d'être lisible par ses amis.
  // C'est `DELETE /v1/library` qui efface, et lui seul.
  if ("shareLibrary" in data) {
    patch.push("share_library = ?");
    values.push(data.shareLibrary ? 1 : 0);
  }
  if (!patch.length) return json({ account: publicAccount(session.account) });

  values.push(session.accountId);
  try {
    await env.DB.prepare(`UPDATE accounts SET ${patch.join(", ")} WHERE id = ?`)
      .bind(...values)
      .run();
  } catch (e) {
    // Les index uniques tranchent les courses que les contrôles ci-dessus ne peuvent pas
    // voir : deux requêtes parties en même temps pour le même pseudo ou le même SteamID.
    if (estDoublonDePseudo(e)) return fail(409, "pseudo_pris", PSEUDO_PRIS);
    if (String(e).includes("UNIQUE")) {
      return fail(
        409,
        "steam_deja_lie",
        "Ce compte Steam vient d'être relié à un autre compte Torii.",
      );
    }
    throw e;
  }

  const fresh = await env.DB.prepare(`SELECT ${COLONNES_COMPTE} FROM accounts WHERE id = ?`)
    .bind(session.accountId)
    .first();
  return json({ account: publicAccount(fresh) });
}

const PSEUDO_TROP_TOT = "Tu ne peux changer de pseudo qu'une fois tous les 30 jours.";

/**
 * Quand le pseudo pourra de nouveau changer (instant Unix), ou `null` s'il le peut déjà.
 * Jamais changé (`null`) : le premier changement est libre — corriger une faute juste
 * après l'inscription, ou quitter le pseudo par défaut des anciennes versions.
 */
export function prochainChangement(changeAt, instant = now()) {
  if (!changeAt) return null;
  const libre = changeAt + DELAI_CHANGEMENT;
  return libre > instant ? libre : null;
}

/** Vue d'un compte destinée à son propriétaire (camelCase, comme le reste du front). */
export function publicAccount(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    friendCode: row.friend_code,
    steamId: row.steam_id || null,
    steamDiscoverable: !!row.steam_discoverable,
    // Mes amis peuvent-ils consulter ma bibliothèque ? Ne dit rien de la synchronisation
    // elle-même, qui est une préférence locale du client (cf. src/library.js).
    shareLibrary: !!row.share_library,
    hiddenStores: lireRevendeurs(row.hidden_stores),
    // Quand le pseudo pourra de nouveau changer (instant Unix), `null` s'il le peut déjà.
    displayNameChangeableAt: prochainChangement(row.display_name_changed_at),
  };
}

/** Revendeurs retenus par compte. Au-delà, c'est un client qui boucle, pas un choix. */
const MAX_REVENDEURS = 200;
const MAX_NOM_REVENDEUR = 80;

/** La liste stockée. Une colonne illisible ne doit pas priver quelqu'un de son compte. */
function lireRevendeurs(texte) {
  try {
    const liste = JSON.parse(texte || "[]");
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

/**
 * Ce qu'on accepte de stocker : des noms bornés, sans doublon, toujours dans le même ordre.
 * Le serveur ne les compare à rien : un revendeur inconnu aujourd'hui peut exister demain.
 */
export function normaliserRevendeurs(liste) {
  const noms = liste
    .filter((n) => typeof n === "string")
    .map((n) => n.trim().slice(0, MAX_NOM_REVENDEUR))
    .filter(Boolean);
  return [...new Set(noms)].sort().slice(0, MAX_REVENDEURS);
}

/**
 * `PUT /v1/me/hidden-stores` — les revendeurs masqués du compte, en entier.
 *
 * 🔑 La liste entière plutôt qu'un ajout ou un retrait : le dernier appareil qui parle a raison,
 * et un appel rejoué après une coupure réseau ne change rien.
 */
export async function setHiddenStores(request, env, session) {
  const data = await body(request);
  if (!Array.isArray(data?.stores)) {
    return fail(400, "requete_invalide", "Il manque la liste des revendeurs.");
  }
  const stores = normaliserRevendeurs(data.stores);
  await env.DB.prepare("UPDATE accounts SET hidden_stores = ? WHERE id = ?")
    .bind(JSON.stringify(stores), session.accountId)
    .run();
  return json({ stores });
}
