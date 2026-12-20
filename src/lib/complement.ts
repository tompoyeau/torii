import type { GameMeta, StoreGame } from "../types";

/**
 * Ce qu'IGDB change à une fiche déjà affichée. 🔑 Il comble, il ne remplace pas : ce qui vient de
 * Steam est dans la langue de l'utilisateur, et un texte qui change pendant qu'on le lit gêne.
 * Sans réponse (`null`), la fiche reste telle quelle et cesse d'attendre.
 */
export function champsDuComplement(fiche: StoreGame, plus: GameMeta | null): Partial<StoreGame> {
  return {
    aCompleter: false,
    coverUrl: fiche.coverUrl ?? plus?.coverUrl,
    heroUrl: fiche.heroUrl ?? plus?.heroUrl,
    description: fiche.description ?? plus?.description,
    genre: fiche.genre ?? plus?.genre,
    developer: fiche.developer ?? plus?.developer,
    year: fiche.year ?? plus?.year,
    screenshots: fiche.screenshots.length ? fiche.screenshots : plus?.screenshots ?? [],
  };
}
