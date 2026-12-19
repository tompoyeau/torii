/**
 * Prix de secours : de quand ils datent, et quand les redemander. Sans dépendance, pour être
 * testé tel quel (`tests/reprise.test.mjs`). L'orchestration est dans `composables/useReprise`.
 */

/** Tout ce qui porte un prix : carte de grille, jeu d'un rayon, ligne de wishlist, fiche. */
export interface AvecReleve {
  /** Heure du relevé (Unix, secondes) d'un prix de secours ; absent ou `null` pour un prix du moment. */
  releve?: number | null;
}

/** Le relevé le plus ancien de ces jeux, `null` si tous les prix sont du moment. */
export function plusAncienReleve(jeux: readonly AvecReleve[]): number | null {
  let min: number | null = null;
  for (const { releve } of jeux) {
    if (releve && (min === null || releve < min)) min = releve;
  }
  return min;
}

const MINIMUM = 10;
const MAXIMUM = 600;

/**
 * Secondes avant le prochain essai. Le premier suit ce que le comparateur a annoncé ; les
 * suivants s'espacent (30 s, 1 min, 2 min… 10 min au plus), pour ne pas insister pendant une
 * longue panne.
 */
export function delaiAvantReprise(annonce: number, essaisRates: number): number {
  const recul = essaisRates > 0 ? 30 * 2 ** Math.min(essaisRates - 1, 5) : 0;
  return Math.min(Math.max(annonce, recul, MINIMUM), MAXIMUM);
}

/** Cet instant (Unix, secondes) est-il aujourd'hui ? Un prix de secours a un jour au plus. */
export function estAujourdhui(instant: number, maintenant = new Date()): boolean {
  return new Date(instant * 1000).toDateString() === maintenant.toDateString();
}
