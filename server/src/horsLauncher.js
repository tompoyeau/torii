/**
 * Torii — les jeux hors launcher suivent le compte.
 *
 * Un jeu ajouté à la main, ou repéré hors de tout launcher, n'a pas de compte Steam ou Epic
 * pour se souvenir qu'on l'a : seul le PC le savait, dans ses fichiers. Une réinstallation de
 * Windows, ou un deuxième PC, et il fallait tout refaire. Le compte Torii en garde donc la
 * liste, et chaque PC la réconcilie avec la sienne (`src-tauri/src/hors_launcher_compte.rs`).
 *
 * 🔑 LA LISTE ENTIÈRE, AVEC UNE VERSION. Le PC fusionne lui-même (il sait ce qui a changé de
 * son côté depuis la dernière fois) et renvoie le résultat en une écriture. Pour que deux PC
 * qui écrivent en même temps ne s'effacent pas, l'écriture porte la version qu'elle remplace :
 * si une autre est passée entre-temps, elle est refusée (`applique: false`) et le PC refait sa
 * fusion sur la liste à jour.
 *
 * Personne d'autre que le titulaire du compte ne lit cette liste.
 *
 * 🔒 CE QUI SE LANCE N'EST PAS ICI. Chemin de l'exécutable, arguments et dossier du jeu restent
 * sur chaque PC, et ce qu'un ancien client enverrait encore est jeté (`normaliserJeux`) : une
 * liste qui dirait au PC quoi exécuter ferait d'une session volée, ou de ce serveur, de quoi
 * lancer n'importe quel programme chez la personne. Les images ne sont gardées qu'en
 * `https://` : un `file:` viserait un fichier du PC qui la reçoit.
 */

import { body, clamp, fail, json, now } from "./lib.js";

/** Au-delà, c'est un client qui boucle, pas une collection. */
export const MAX_JEUX = 2_000;
/** Une ligne D1 plafonne vers 2 Mo : on reste en dessous, descriptions comprises. */
const MAX_CORPS = 1_500_000;
const MAX_TITRE = 300;
const MAX_ADRESSE = 1_000;
const MAX_COURT = 200;
const MAX_DESCRIPTION = 4_000;
const MAX_CAPTURES = 20;

/**
 * Id d'un jeu hors launcher : `manual:…` ou `detected:…`, puis le slug de son titre (lettres
 * de toutes les langues comprises, cf. `slug` côté Rust).
 */
export const ID_JEU = /^(manual|detected):[^\s/\\]{1,200}$/u;

/** Une chaîne bornée, ou `null` si elle est vide. */
function texte(valeur, max) {
  return clamp(valeur, max) || null;
}

/** Une adresse d'image en `https://`, ou `null`. */
function image(valeur) {
  const adresse = clamp(valeur, MAX_ADRESSE);
  return adresse.toLowerCase().startsWith("https://") ? adresse : null;
}

/** Une année plausible, ou `null`. */
function annee(valeur) {
  return Number.isInteger(valeur) && valeur >= 1950 && valeur <= 2100 ? valeur : null;
}

/**
 * La liste telle qu'on la garde : un jeu par id, bornée, chaque champ à sa taille. Un jeu sans
 * id valable ou sans titre est écarté : rien à afficher, rien à retrouver.
 *
 * Les champs sont ceux d'un jeu hors launcher sur le PC (`GameDto`), sans ce qui ne vaut que
 * pour un appareil : de quoi le lancer (cf. l'en-tête), installé ou non, favori, masqué,
 * dernière partie.
 */
export function normaliserJeux(liste) {
  const vus = new Set();
  const jeux = [];
  for (const brut of Array.isArray(liste) ? liste : []) {
    const id = typeof brut?.id === "string" ? brut.id.trim() : "";
    const title = clamp(brut?.title, MAX_TITRE);
    if (!ID_JEU.test(id) || !title || vus.has(id)) continue;
    vus.add(id);
    jeux.push({
      id,
      title,
      coverUrl: image(brut?.coverUrl),
      heroUrl: image(brut?.heroUrl),
      genre: texte(brut?.genre, MAX_COURT),
      description: texte(brut?.description, MAX_DESCRIPTION),
      developer: texte(brut?.developer, MAX_COURT),
      year: annee(brut?.year),
      screenshots: (Array.isArray(brut?.screenshots) ? brut.screenshots : [])
        .map(image)
        .filter(Boolean)
        .slice(0, MAX_CAPTURES),
    });
    if (jeux.length >= MAX_JEUX) break;
  }
  return jeux;
}

/** La liste stockée. Une colonne illisible ne doit pas priver quelqu'un de ses jeux. */
function lire(texteStocke) {
  try {
    const liste = JSON.parse(texteStocke || "[]");
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

/**
 * `GET /v1/me/hors-launcher` — la liste du compte et sa version (0 : jamais écrite).
 *
 * `accountId` voyage avec : le PC s'en sert pour savoir si l'état retenu de sa dernière
 * synchronisation concerne bien ce compte-là.
 */
export async function readHorsLauncher(request, env, session) {
  const ligne = await env.DB.prepare("SELECT items, version FROM hors_launcher WHERE account_id = ?")
    .bind(session.accountId)
    .first();
  return json({
    accountId: session.accountId,
    // Repassée au filtre : rien de ce qui a pu être stocké avant ne ressort tel quel.
    items: ligne ? normaliserJeux(lire(ligne.items)) : [],
    version: ligne?.version ?? 0,
  });
}

/**
 * `PUT /v1/me/hors-launcher` — remplace la liste, si elle en est toujours à `version`.
 *
 * Réponse : `{ applique: true, version }` (la nouvelle), ou `{ applique: false, version }`
 * (celle qui est passée entre-temps) — pas une erreur : le PC relit et refusionne.
 */
export async function setHorsLauncher(request, env, session) {
  const donnees = await body(request, MAX_CORPS);
  if (!Array.isArray(donnees?.items) || !Number.isInteger(donnees?.version) || donnees.version < 0) {
    return fail(400, "requete_invalide", "Il manque la liste des jeux.");
  }
  const items = JSON.stringify(normaliserJeux(donnees.items));
  const quand = now();

  // L'écriture ne passe que sur la version attendue : c'est elle qui arbitre deux PC.
  const resultat =
    donnees.version === 0
      ? await env.DB.prepare(
          `INSERT INTO hors_launcher (account_id, items, version, updated_at) VALUES (?, ?, 1, ?)
           ON CONFLICT (account_id) DO NOTHING`,
        )
          .bind(session.accountId, items, quand)
          .run()
      : await env.DB.prepare(
          `UPDATE hors_launcher SET items = ?, version = version + 1, updated_at = ?
            WHERE account_id = ? AND version = ?`,
        )
          .bind(items, quand, session.accountId, donnees.version)
          .run();

  if (resultat.meta?.changes) return json({ applique: true, version: donnees.version + 1 });
  const actuelle = await env.DB.prepare("SELECT version FROM hors_launcher WHERE account_id = ?")
    .bind(session.accountId)
    .first();
  return json({ applique: false, version: actuelle?.version ?? 0 });
}
