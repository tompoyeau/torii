/**
 * Torii — compteurs journaliers : ce que le service accepte de faire en un jour (UTC).
 *
 * 🔑 LA RESSOURCE LA PLUS FRAGILE EST L'ENVOI D'E-MAILS : l'offre gratuite en donne 100 par jour.
 * Une fois vidée, plus personne ne se connecte, comptes existants compris. Les limites de
 * `wrangler.toml` se comptent à la minute et par centre de données : elles freinent une rafale,
 * elles ne protègent pas une journée. D'où ces compteurs-ci, en base, exacts et partagés.
 *
 * Deux sortes de clés dans `quotas_jour` :
 *   * `envois:web`, `envois:appli` — les e-mails partis, une réserve par provenance ;
 *   * `codes:<réseau>`, `comptes:<réseau>` — ce qu'une même connexion internet a demandé.
 */

import { fail, hmac, now } from "./lib.js";

/**
 * E-mails de connexion par jour, par provenance. Leur somme est ce que donne l'offre d'envoi.
 *
 * 🔑 Deux réserves et pas une : une attaque sur l'une laisse l'autre entière. Le web a le contrôle
 * anti-robot ; l'application ne l'a pas, et un script peut se faire passer pour elle.
 */
export const ENVOIS_PAR_JOUR = { web: 50, appli: 50 };

/** Codes demandés par jour et par connexion internet (un foyer, un bureau, parfois un opérateur mobile). */
export const CODES_PAR_RESEAU = 10;

/** Comptes créés par jour et par connexion internet. */
export const COMPTES_PAR_RESEAU = 3;

const jour = () => Math.floor(now() / 86400);

/**
 * Le réseau d'une adresse IP : elle-même en IPv4, son préfixe /64 en IPv6.
 *
 * 🔑 Un abonné IPv6 reçoit au moins un /64 entier, soit 2^64 adresses : compter par adresse ne
 * limiterait personne.
 */
export function reseau(ip) {
  if (!ip.includes(":")) return ip;
  // Une IPv4 écrite en IPv6 : sans ce cas, toutes partageraient le même préfixe.
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  const [debut, fin] = ip.toLowerCase().split("::");
  const groupes = debut ? debut.split(":") : [];
  if (fin !== undefined) {
    const suite = fin ? fin.split(":") : [];
    while (groupes.length + suite.length < 8) groupes.push("0");
    groupes.push(...suite);
  }
  return `${groupes.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Le réseau d'où vient une requête. `local` sous `wrangler dev`, qui ne pose pas l'en-tête. */
export const reseauDe = (request) => reseau(request.headers.get("cf-connecting-ip") || "local");

/**
 * La clé d'un réseau. L'adresse IP n'est jamais écrite : seulement une empreinte signée au poivre,
 * qui change chaque jour (on ne peut pas suivre une connexion) et que le ménage efface la nuit.
 */
async function cleReseau(env, sorte, request) {
  return `${sorte}:${(await hmac(`reseau:${jour()}:${reseauDe(request)}`, env.PEPPER)).slice(0, 32)}`;
}

/**
 * Prend une unité sur un compteur. `false` si le plafond est atteint.
 *
 * 🔑 Une seule instruction SQL : lire puis écrire laisserait passer des demandes simultanées
 * au-delà du plafond. Un compteur plein ne coûte plus aucune écriture.
 */
async function prendre(env, cle, plafond) {
  const ligne = await env.DB.prepare(
    `INSERT INTO quotas_jour (cle, jour, n) VALUES (?, ?, 1)
     ON CONFLICT(cle, jour) DO UPDATE SET n = n + 1 WHERE n < ?
     RETURNING n`,
  )
    .bind(cle, jour(), plafond)
    .first();
  return ligne !== null;
}

async function epuise(env, cle, plafond) {
  const ligne = await env.DB.prepare("SELECT n FROM quotas_jour WHERE cle = ? AND jour = ?")
    .bind(cle, jour())
    .first();
  return !!ligne && ligne.n >= plafond;
}

/**
 * Réserve l'envoi d'un code. Renvoie la réponse de refus, ou `null`. À appeler en tout dernier,
 * juste avant l'envoi : une demande refusée pour une autre raison ne doit rien consommer.
 *
 * 🔑 La réserve du jour est regardée avant de compter le réseau : une fois vide, une attaque menée
 * depuis des milliers d'adresses n'écrit plus rien en base.
 */
export async function reserverEnvoi(env, request, provenance) {
  const reserve = `envois:${provenance}`;
  const plafond = ENVOIS_PAR_JOUR[provenance];
  const vide = () => {
    console.warn(`réserve d'e-mails du jour épuisée : ${provenance}`);
    return fail(429, "envois_epuises", "Torii a envoyé tous ses codes pour aujourd'hui. Réessaie demain.");
  };
  if (await epuise(env, reserve, plafond)) return vide();
  if (!(await prendre(env, await cleReseau(env, "codes", request), CODES_PAR_RESEAU))) {
    return fail(429, "codes_epuises", "Trop de codes demandés depuis cette connexion aujourd'hui. Réessaie demain.");
  }
  return (await prendre(env, reserve, plafond)) ? null : vide();
}

/** Réserve la création d'un compte. Renvoie la réponse de refus, ou `null`. */
export async function reserverCompte(env, request) {
  if (await prendre(env, await cleReseau(env, "comptes", request), COMPTES_PAR_RESEAU)) return null;
  return fail(429, "comptes_epuises", "Trop de comptes créés depuis cette connexion aujourd'hui. Réessaie demain.");
}

/** Pour le ménage nocturne : les jours passés, empreintes de réseaux comprises. */
export const oublierJoursPasses = (env) => env.DB.prepare("DELETE FROM quotas_jour WHERE jour < ?").bind(jour());
