import { ref } from "vue";
import { modeDemo, wishlistSorties } from "../lib/tauri";
import type { Sortie } from "../types";

/**
 * Les dates de sortie des jeux de la wishlist, pour le calendrier des sorties.
 *
 * Demandées à Steam à l'ouverture du calendrier seulement, en un appel pour toute la liste
 * (par tranches de 100) : la page Wishlist reste aussi rapide qu'avant, et ITAD n'est jamais
 * sollicité (sa clé est partagée par tous les joueurs). Gardées pour la session ; le bouton
 * « Actualiser » les oublie.
 */
const sorties = ref<Map<number, Sortie>>(new Map());
/** Jeux déjà demandés : un jeu que Steam ne connaît pas n'est pas redemandé à chaque ouverture. */
const demandes = new Set<number>();
const chargement = ref(false);
const indisponible = ref(false);

async function charger(appIds: number[]) {
  const manquants = [...new Set(appIds)].filter((a) => a > 0 && !demandes.has(a));
  if (!manquants.length || chargement.value) return;
  chargement.value = true;
  indisponible.value = false;
  const lues = (await wishlistSorties(manquants)) ?? (modeDemo() ? sortiesFictives() : null);
  chargement.value = false;
  if (!lues) {
    indisponible.value = true;
    return;
  }
  for (const a of manquants) demandes.add(a);
  const suite = new Map(sorties.value);
  for (const [appId, sortie] of Object.entries(lues)) suite.set(Number(appId), sortie);
  sorties.value = suite;
}

function oublier() {
  demandes.clear();
  sorties.value = new Map();
  indisponible.value = false;
}

export function useSortiesWishlist() {
  return { sorties, chargement, indisponible, charger, oublier };
}

// --- Données fictives (preview web hors Tauri), accordées à la wishlist fictive ---

const unix = (d: Date) => Math.floor(d.getTime() / 1000);
/** Dans `mois` mois, le `jour`. Les jeux à venir le restent quelle que soit la date de la démo. */
function dans(mois: number, jour: number): number {
  const d = new Date();
  return unix(new Date(d.getFullYear(), d.getMonth() + mois, jour, 12));
}

function sortiesFictives(): Record<string, Sortie> {
  const sorti = (releaseDate: number): Sortie => ({ releaseDate, releaseDisplay: "date_full", releaseText: null, comingSoon: false });
  return {
    // Dates réelles (Steam).
    1245620: sorti(1645744078),
    1086940: sorti(1691074826),
    1091500: sorti(1607558400),
    292030: sorti(1431937260),
    2075800: sorti(1787842830),
    // Jeux fictifs de la démo.
    9000001: { releaseDate: dans(1, 14), releaseDisplay: "date_full", releaseText: null, comingSoon: true },
    9000002: { releaseDate: dans(3, 1), releaseDisplay: "date_month", releaseText: null, comingSoon: true },
    9000003: { releaseDate: dans(6, 1), releaseDisplay: "date_quarter", releaseText: null, comingSoon: true },
    9000004: { releaseDate: null, releaseDisplay: "text_comingsoon", releaseText: null, comingSoon: true },
  };
}
