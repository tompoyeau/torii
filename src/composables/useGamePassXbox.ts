import { computed, effectScope, shallowRef, watch } from "vue";
import { xboxGamePass } from "../lib/tauri";
import type { Game } from "../types";
import { useLibrary } from "./useLibrary";

/**
 * Les jeux Xbox de la bibliothèque qui sont au catalogue du PC Game Pass aujourd'hui.
 *
 * 🔑 Ça parle du jeu, pas du joueur : Torii ne sait ni s'il est abonné, ni s'il a acheté le
 * jeu. Seuls les jeux qu'il n'a pas dits achetés portent le repère.
 */
const auCatalogue = shallowRef<ReadonlySet<string> | null>(null);
let demarre = false;

function demarrer() {
  if (demarre) return;
  demarre = true;
  const { games } = useLibrary();
  // Hors de tout composant : le relevé vaut pour toute la session, pas pour une carte.
  effectScope(true).run(() => {
    const jeux = computed(() => games.value.filter((g) => g.xboxAccess).flatMap(idsXbox).sort().join());
    watch(
      jeux,
      async (ids) => {
        if (!ids) return;
        const lus = await xboxGamePass();
        // Microsoft muet : on garde ce qu'on savait plutôt que d'affirmer le contraire.
        if (lus) auCatalogue.value = new Set(lus);
      },
      { immediate: true },
    );
  });
}

/** Les ids des copies Xbox d'un jeu : une carte fusionnée peut en réunir plusieurs (Fallout 4 et sa réédition). */
function idsXbox(game: Game): string[] {
  return game.sources?.filter((s) => s.platform === "xbox").map((s) => s.id ?? game.id) ?? [game.id];
}

export function useGamePassXbox() {
  demarrer();

  /** Au Game Pass aujourd'hui ? `null` : le jeu n'est pas concerné, ou on ne sait pas. */
  function auGamePass(game: Game): boolean | null {
    if (!game.xboxAccess || !auCatalogue.value) return null;
    const connus = auCatalogue.value;
    return idsXbox(game).some((id) => connus.has(id));
  }

  return { auGamePass };
}
