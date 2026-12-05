/**
 * Ce qu'on peut dire d'un pseudo avant de l'envoyer : sa longueur et ses caractères, pour que
 * la personne le voie en tapant plutôt qu'au clic.
 *
 * ⚠️ Le SERVEUR décide (`server/src/pseudo.js`) : noms réservés, insultes, alphabets mêlés,
 * pseudo déjà pris, délai de 30 jours. Ces règles-ci en sont un simple reflet, à garder
 * alignées sur les siennes ; un écart ne fait qu'avancer ou retarder le refus.
 */
import type { Cle } from "../i18n";

export const PSEUDO_MAX = 40;
const PSEUDO_MIN = 2;
const PERMIS = /^[\p{L}\p{M}\p{Nd} \-_.']+$/u;

/** Le pseudo tel que le serveur le gardera : NFC, espaces resserrées. */
export function normaliserPseudo(brut: string): string {
  return brut.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/** Ce qui cloche dans ce pseudo, ou `null`. Un champ vide n'est pas une erreur à afficher. */
export function erreurPseudo(brut: string): Cle | null {
  const pseudo = normaliserPseudo(brut);
  if (!pseudo) return null;
  const longueur = [...pseudo].length;
  if (longueur < PSEUDO_MIN || longueur > PSEUDO_MAX) return "comptes.torii.pseudoErreur.longueur";
  if (!PERMIS.test(pseudo)) return "comptes.torii.pseudoErreur.caracteres";
  return null;
}
