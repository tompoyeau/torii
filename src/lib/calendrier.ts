import type { Sortie } from "../types";

/**
 * Le calendrier des sorties de la wishlist : les jeux rangés en colonnes, de gauche à droite
 * dans le temps, avec « Aujourd'hui » entre ce qui est sorti et ce qui est attendu.
 *
 * 🔑 UNE DATE EST AUSSI PRÉCISE QUE CE QU'A DONNÉ L'ÉDITEUR. Steam annonce un jour, un mois,
 * un trimestre, une année ou un simple « Prochainement » : un jeu attendu « T2 2027 » a sa
 * propre colonne, après juin 2027, plutôt qu'une date inventée au 1er avril. Et un jeu que
 * Steam ne connaît pas (wishlist universelle) n'est pas « à venir » : sa date est inconnue.
 *
 * Seules les colonnes qui ont des jeux existent : une wishlist couvre souvent dix ans, et des
 * mois vides n'apprendraient rien. Les jeux sortis depuis plus d'un an sont groupés par année.
 *
 * Pur (aucune dépendance à Vue ni à la langue) : les libellés sont l'affaire du composant.
 */

export type GenreColonne = "anneePassee" | "mois" | "trimestre" | "annee" | "prochainement" | "inconnue";

export interface CaseJeu<T> {
  jeu: T;
  sortie: Sortie | null;
}

export interface Colonne<T> {
  cle: string;
  genre: GenreColonne;
  annee: number;
  /** Mois (0-11) d'une colonne `mois`, trimestre (1-4) d'une colonne `trimestre`, 0 sinon. */
  periode: number;
  /** Ses jeux sont sortis. */
  passe: boolean;
  jeux: CaseJeu<T>[];
}

export interface Calendrier<T> {
  colonnes: Colonne<T>[];
  /** Index de la première colonne qui n'est pas passée : « Aujourd'hui » se pose juste avant. */
  aujourdhui: number;
  sortis: number;
  aVenir: number;
}

/** Au-delà, un jeu sorti rejoint la colonne de son année. */
const MOIS_DETAILLES = 12;

const moisAbsolu = (d: Date) => d.getFullYear() * 12 + d.getMonth();

interface Place {
  cle: string;
  genre: GenreColonne;
  annee: number;
  periode: number;
  passe: boolean;
  /** Ordre des colonnes, en mois depuis l'an 0 (les fractions départagent un même mois). */
  ordre: number;
}

function placer(sortie: Sortie | null, maintenant: Date): Place {
  const inconnue: Place = { cle: "inconnue", genre: "inconnue", annee: 0, periode: 0, passe: false, ordre: Infinity };
  if (!sortie) return inconnue;
  const d = sortie.releaseDate ? new Date(sortie.releaseDate * 1000) : null;
  const ceMois = moisAbsolu(maintenant);

  if (!sortie.comingSoon) {
    if (!d) return inconnue;
    if (moisAbsolu(d) <= ceMois - MOIS_DETAILLES) {
      const annee = d.getFullYear();
      return { cle: `passee-${annee}`, genre: "anneePassee", annee, periode: 0, passe: true, ordre: annee * 12 + 11.9 };
    }
    return { cle: `sorti-${moisAbsolu(d)}`, genre: "mois", annee: d.getFullYear(), periode: d.getMonth(), passe: true, ordre: moisAbsolu(d) };
  }

  if (!d || sortie.releaseDisplay.startsWith("text")) {
    return { cle: "prochainement", genre: "prochainement", annee: 0, periode: 0, passe: false, ordre: Number.MAX_VALUE };
  }
  // Une date annoncée déjà dépassée (jeu en retard, fiche pas encore mise à jour) reste du
  // côté de l'attente, juste après « Aujourd'hui ».
  const auPlusTot = (ordre: number) => Math.max(ordre, ceMois + 0.5);
  const annee = d.getFullYear();
  switch (sortie.releaseDisplay) {
    case "date_quarter": {
      const t = Math.floor(d.getMonth() / 3) + 1;
      return { cle: `trimestre-${annee}-${t}`, genre: "trimestre", annee, periode: t, passe: false, ordre: auPlusTot(annee * 12 + t * 3 - 1 + 0.7) };
    }
    case "date_year":
      return { cle: `annee-${annee}`, genre: "annee", annee, periode: 0, passe: false, ordre: auPlusTot(annee * 12 + 11.8) };
    default: {
      const m = Math.max(moisAbsolu(d), ceMois);
      return { cle: `attendu-${m}`, genre: "mois", annee: Math.floor(m / 12), periode: m % 12, passe: false, ordre: m + 0.5 };
    }
  }
}

export function calendrier<T>(
  jeux: T[],
  sortieDe: (jeu: T) => Sortie | null | undefined,
  titreDe: (jeu: T) => string,
  maintenant: Date = new Date(),
): Calendrier<T> {
  const parCle = new Map<string, Colonne<T> & { ordre: number }>();
  let sortis = 0;
  let aVenir = 0;
  for (const jeu of jeux) {
    const sortie = sortieDe(jeu) ?? null;
    const place = placer(sortie, maintenant);
    if (place.genre !== "inconnue") {
      if (place.passe) sortis++;
      else aVenir++;
    }
    let colonne = parCle.get(place.cle);
    if (!colonne) {
      colonne = { cle: place.cle, genre: place.genre, annee: place.annee, periode: place.periode, passe: place.passe, ordre: place.ordre, jeux: [] };
      parCle.set(place.cle, colonne);
    }
    colonne.jeux.push({ jeu, sortie });
  }

  const colonnes = [...parCle.values()].sort((a, b) => a.ordre - b.ordre);
  for (const c of colonnes) {
    c.jeux.sort(
      (a, b) => (a.sortie?.releaseDate ?? 0) - (b.sortie?.releaseDate ?? 0) || titreDe(a.jeu).localeCompare(titreDe(b.jeu)),
    );
  }
  const premiere = colonnes.findIndex((c) => !c.passe);
  return {
    colonnes: colonnes.map(({ ordre: _ordre, ...c }) => c),
    aujourdhui: premiere === -1 ? colonnes.length : premiere,
    sortis,
    aVenir,
  };
}
