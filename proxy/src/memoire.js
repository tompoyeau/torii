/**
 * La mémoire commune : ce qu'un joueur a fait demander au comparateur sert à tous les autres.
 *
 * 🔑 PAR JEU, ET PAS PAR LISTE. Le cache de Cloudflare range une réponse sous la question entière :
 * une page de recherche, un rayon et une wishlist qui ont le même jeu en commun ne partageaient
 * rien. Ici (base D1 `MEMOIRE`), une question de 40 jeux prend ceux qu'on connaît et n'envoie que
 * les autres à ITAD, en un appel. Et la base est la même partout, là où le cache est propre à
 * chaque centre de données.
 *
 * ⚠️ La base est un confort, jamais une condition : absente, en panne ou à court d'écritures, tout
 * passe par le chemin ordinaire de `worker.js`.
 */

import { maintenant } from "./secours.js";

const MINUTE = 60;
const HEURE = 3600;
const JOUR = 86400;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Les questions qui portent sur une liste de jeux.
 *
 * `frais` : servi sans rappeler ITAD (`fraisSeul` quand un seul jeu est demandé : c'est une fiche,
 * où quelqu'un s'apprête à acheter). `secours` : servi daté, si ITAD refuse. `partiel` : un secours
 * incomplet vaut mieux que rien. ⚠️ Pas pour les abonnements : les clients retiennent un jeu absent
 * de la réponse comme « dans aucun abonnement ».
 */
export const MEMOIRES = {
  "games/prices/v3": {
    genre: "prix", parPays: true, cle: UUID, frais: 20 * MINUTE, fraisSeul: 5 * MINUTE, absent: 20 * MINUTE,
    secours: 6 * HEURE, partiel: true,
  },
  "games/subs/v1": {
    genre: "abonnements", parPays: true, cle: UUID, frais: 6 * HEURE, absent: 6 * HEURE, secours: JOUR, partiel: false,
  },
  "lookup/id/shop/61/v1": {
    genre: "steam", parPays: false, objet: true, cle: /^app\/\d{1,10}$/, frais: 30 * JOUR, absent: JOUR, secours: 90 * JOUR,
    partiel: true,
  },
};

/** Jeux par question : la limite d'ITAD. */
export const MAX_JEUX = 200;

/**
 * 🔑 LES ÉCRITURES SONT COMPTÉES. L'offre gratuite en donne 100 000 par jour à TOUT le compte
 * Cloudflare, et la base des comptes Torii en vit aussi : les épuiser ici empêcherait de se
 * connecter. Au-delà de cette part, la mémoire se lit encore mais ne s'écrit plus jusqu'à demain.
 */
export const MAX_ECRITURES = 40_000;

/** Une demande ne compte qu'une fois par tranche : sinon chaque lecture coûterait une écriture. */
const TRANCHE_DEMANDE = 6 * HEURE;
const MAX_VUES = 28;

const aujourdhui = () => new Date().toISOString().slice(0, 10);

/**
 * La question, si elle porte sur une liste que cette mémoire sait découper ; `null` sinon. Un
 * paramètre inattendu changerait peut-être la réponse : il passe par le chemin ordinaire.
 */
export function lireQuestion(endpoint, url, corps) {
  const sorte = MEMOIRES[endpoint];
  if (!sorte) return null;
  const parametres = [...url.searchParams];
  const pays = url.searchParams.get("country") ?? "";
  if (parametres.length !== (sorte.parPays ? 1 : 0) || (sorte.parPays && !/^[A-Z]{2}$/.test(pays))) return null;

  let liste;
  try {
    liste = JSON.parse(corps);
  } catch {
    return null;
  }
  if (!Array.isArray(liste) || !liste.length || liste.length > MAX_JEUX) return null;
  if (!liste.every((c) => typeof c === "string" && sorte.cle.test(c))) return null;
  return { endpoint, sorte, genre: sorte.parPays ? `${sorte.genre}/${pays}` : sorte.genre, cles: [...new Set(liste)] };
}

/** Ce qu'on sait déjà de ces jeux, et ce qu'il reste à écrire aujourd'hui. */
export async function lire(base, { genre, cles }) {
  const [lignes, compteur] = await base.batch([
    base
      .prepare(
        `SELECT cle, donnees, releve, expire, demande FROM memoire
         WHERE genre = ?1 AND cle IN (SELECT value FROM json_each(?2))`,
      )
      .bind(genre, JSON.stringify(cles)),
    base.prepare("SELECT n FROM ecritures WHERE jour = ?1").bind(aujourdhui()),
  ]);
  return {
    connus: new Map(lignes.results.map((l) => [l.cle, l])),
    reste: Math.max(0, MAX_ECRITURES - (compteur.results[0]?.n ?? 0)),
  };
}

/** Cette ligne peut-elle servir sans rappeler ITAD ? */
export function estFraiche(sorte, ligne, seul, t = maintenant()) {
  const absente = ligne.donnees === null || ligne.donnees === "null";
  const duree = absente ? sorte.absent : seul ? (sorte.fraisSeul ?? sorte.frais) : sorte.frais;
  return t - ligne.releve < duree && (ligne.expire === null || ligne.expire > t);
}

/** La fin de la première offre à se terminer : passé ce moment, le prix retenu est faux. */
function premiereFin(jeu) {
  const fins = (Array.isArray(jeu?.deals) ? jeu.deals : []).map((o) => Date.parse(o?.expiry ?? "")).filter((f) => f > 0);
  return fins.length ? Math.floor(Math.min(...fins) / 1000) : null;
}

/**
 * La réponse d'ITAD, découpée par jeu. `null` si elle n'a pas la forme attendue. Un jeu demandé
 * qu'elle ne cite pas est retenu aussi : sans ça, un jeu sans offre serait redemandé à chaque fois.
 */
export function decouper({ sorte, cles }, texte) {
  let donnees;
  try {
    donnees = JSON.parse(texte);
  } catch {
    return null;
  }
  const lus = new Map();
  if (sorte.objet) {
    if (!donnees || typeof donnees !== "object" || Array.isArray(donnees)) return null;
    // Un appid que la réponse ne cite pas n'est pas tranché : rien à en retenir.
    for (const cle of cles) if (Object.hasOwn(donnees, cle)) lus.set(cle, { donnees: JSON.stringify(donnees[cle]), expire: null });
    return lus;
  }
  if (!Array.isArray(donnees)) return null;
  for (const cle of cles) lus.set(cle, { donnees: null, expire: null });
  for (const jeu of donnees) {
    const cle = typeof jeu?.id === "string" ? jeu.id.toLowerCase() : "";
    if (lus.has(cle)) lus.set(cle, { donnees: JSON.stringify(jeu), expire: premiereFin(jeu) });
  }
  return lus;
}

/** Recompose une réponse d'ITAD, depuis des morceaux `[clé, JSON]` qui n'ont pas à être relus. */
export function recomposer({ sorte }, morceaux) {
  const cites = morceaux.filter(([, donnees]) => donnees !== null);
  if (sorte.objet) return `{${cites.map(([cle, donnees]) => `${JSON.stringify(cle)}:${donnees}`).join()}}`;
  return `[${cites.map(([, donnees]) => donnees).join()}]`;
}

const compter = (base, n) =>
  base
    .prepare("INSERT INTO ecritures (jour, n) VALUES (?1, ?2) ON CONFLICT (jour) DO UPDATE SET n = n + excluded.n")
    .bind(aujourdhui(), n);

/** Lignes par requête : D1 borne à 2 Mo ce qu'on lui passe, et un jeu à vingt offres en fait dix Ko. */
const PAR_ECRITURE = 50;

/** Retient ce qu'ITAD vient de dire. `demandes` : un joueur l'a demandé (et pas le rafraîchissement). */
export async function retenir(base, genre, lus, reste, demandes = true) {
  const t = maintenant();
  const vues = demandes && genre.startsWith("prix/") ? 1 : 0;
  const lignes = [...lus].map(([cle, { donnees, expire }]) => ({ cle, donnees, expire }));
  // Une ligne, son entrée d'index, et le compteur.
  const cout = lignes.length * (1 + vues) + 1;
  if (!lignes.length || cout > reste) return;
  const requetes = [];
  for (let i = 0; i < lignes.length; i += PAR_ECRITURE) {
    requetes.push(
      base
        .prepare(
          `INSERT INTO memoire (genre, cle, donnees, releve, expire, demande, vues)
           SELECT ?1, json_extract(value, '$.cle'), json_extract(value, '$.donnees'), ?3, json_extract(value, '$.expire'), ?3, ?4
           FROM json_each(?2) WHERE true
           ON CONFLICT (genre, cle) DO UPDATE SET
             donnees = excluded.donnees, releve = excluded.releve, expire = excluded.expire`,
        )
        .bind(genre, JSON.stringify(lignes.slice(i, i + PAR_ECRITURE)), t, vues),
    );
  }
  await base.batch([...requetes, compter(base, cout)]);
}

/** Note que ces jeux intéressent quelqu'un, une fois par tranche de six heures. */
export async function noterDemande(base, { genre, sorte }, connus, reste) {
  if (sorte.genre !== "prix") return;
  const t = maintenant();
  const cles = [...connus.values()].filter((l) => t - l.demande >= TRANCHE_DEMANDE).map((l) => l.cle);
  const cout = cles.length * 2 + 1;
  if (!cles.length || cout > reste) return;
  await base.batch([
    base
      .prepare(
        `UPDATE memoire SET demande = ?1, vues = min(vues + 1, ${MAX_VUES})
         WHERE genre = ?2 AND cle IN (SELECT value FROM json_each(?3))`,
      )
      .bind(t, genre, JSON.stringify(cles)),
    compter(base, cout),
  ]);
}

// --- Les réponses gardées entières ----------------------------------------------------

/** Ce qui ne se découpe pas par jeu : une recherche, la description d'un jeu. */
const ENTIERES = {
  "games/search/v1": { genre: "recherche", frais: 6 * HEURE },
  "games/info/v2": { genre: "infos", frais: JOUR },
};

/**
 * La réponse déjà reçue à cette question : `{ genre, cle, texte, releve, fraiche, reste }`, `texte`
 * valant `null` si personne ne l'a encore posée. `null` si cet endpoint ne se garde pas.
 *
 * 🔑 La question n'est jamais écrite, seulement son empreinte : ce que les gens cherchent n'a pas
 * à se lire dans une base.
 */
export async function lireEntiere(base, endpoint, url) {
  const sorte = ENTIERES[endpoint];
  if (!sorte) return null;
  const octets = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url.search.toLowerCase()));
  const cle = [...new Uint8Array(octets)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const { connus, reste } = await lire(base, { genre: sorte.genre, cles: [cle] });
  const ligne = connus.get(cle);
  return {
    genre: sorte.genre,
    cle,
    reste,
    texte: ligne?.donnees ?? null,
    releve: ligne?.releve ?? 0,
    fraiche: !!ligne && maintenant() - ligne.releve < sorte.frais,
  };
}

export const retenirEntiere = (base, { genre, cle, reste }, texte) =>
  retenir(base, genre, new Map([[cle, { donnees: texte, expire: null }]]), reste);

// --- Le rafraîchissement d'avance -----------------------------------------------------

/** Demandé dans au moins deux tranches : un jeu que personne ne revoit n'a pas à coûter d'écritures. */
const VUES_MIN = 2;
/** Plus personne ne l'a demandé depuis un jour : on cesse de le suivre. */
const OUBLI = JOUR;
const APPELS_PAR_PASSAGE = 3;

/**
 * Les questions à reposer d'avance, pour que les jeux les plus demandés soient toujours frais :
 * 200 jeux par passage au plus, un appel par pays. 200 jeux tous les quarts d'heure font 19 200
 * écritures par jour, la moitié de `MAX_ECRITURES`.
 */
export async function aRafraichir(base) {
  const t = maintenant();
  const [{ results }, compteur] = await base.batch([
    base
      .prepare(
        `SELECT genre, cle, releve, demande FROM memoire
         WHERE vues > 0 AND vues >= ${VUES_MIN} ORDER BY vues DESC LIMIT ${MAX_JEUX}`,
      )
      .bind(),
    base.prepare("SELECT n FROM ecritures WHERE jour = ?1").bind(aujourdhui()),
  ]);
  const reste = Math.max(0, MAX_ECRITURES - (compteur.results[0]?.n ?? 0));

  const ranger = (lignes) => Map.groupBy(lignes, (l) => l.genre);

  const oublies = results.filter((l) => t - l.demande > OUBLI);
  if (oublies.length && oublies.length * 2 + 1 <= reste) {
    await base.batch([
      ...[...ranger(oublies)].map(([genre, lignes]) =>
        base
          .prepare("UPDATE memoire SET vues = 0 WHERE genre = ?1 AND cle IN (SELECT value FROM json_each(?2))")
          .bind(genre, JSON.stringify(lignes.map((l) => l.cle))),
      ),
      compter(base, oublies.length * 2 + 1),
    ]);
  }

  const suivis = results.filter((l) => t - l.demande <= OUBLI && t - l.releve >= 10 * MINUTE);
  const endpoint = "games/prices/v3";
  const questions = [...ranger(suivis)].map(([genre, lignes]) => [genre, lignes.map((l) => l.cle)])
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, APPELS_PAR_PASSAGE)
    .map(([genre, cles]) => ({ endpoint, sorte: MEMOIRES[endpoint], genre, cles }));
  return { questions, reste };
}

/** Une fois par jour : ce qui ne peut plus servir, même en secours. */
export async function purger(base) {
  const t = maintenant();
  await base.batch([
    base.prepare("DELETE FROM memoire WHERE genre <> 'steam' AND releve < ?1").bind(t - 7 * JOUR),
    base.prepare("DELETE FROM memoire WHERE genre = 'steam' AND releve < ?1").bind(t - 90 * JOUR),
    base.prepare("DELETE FROM ecritures WHERE jour < ?1").bind(aujourdhui()),
  ]);
}
