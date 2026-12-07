import { shallowRef } from "vue";
import { modeDemo, storeAbonnements } from "../lib/tauri";
import type { Abonnement } from "../types";

/**
 * Les abonnements (Game Pass, EA Play…) des jeux affichés dans la Boutique.
 *
 * 🔑 UNE CARTE NE DEMANDE JAMAIS SEULE. Chaque carte affichée inscrit son jeu ; les
 * inscriptions d'un même instant (une page, un rayon, une recherche) partent ensemble, en un
 * appel par lot de 200 (la limite du comparateur, dont la clé est partagée par tous les
 * joueurs). Un jeu n'est demandé qu'une fois par session, même si l'appel échoue : la carte
 * reste alors sans bandeau plutôt que de relancer le comparateur à chaque affichage.
 */
const connus = shallowRef<ReadonlyMap<string, Abonnement[]>>(new Map());
const demandes = new Set<string>();
const file = new Set<string>();
let minuteur: ReturnType<typeof setTimeout> | null = null;

const TRANCHE = 200;
/** Le temps que les cartes d'un même écran s'inscrivent toutes. */
const REGROUPEMENT_MS = 60;

const cle = (gameId: string) => gameId.trim().toLowerCase();

export function demanderAbonnements(gameId: string | null | undefined) {
  const id = gameId ? cle(gameId) : "";
  if (!id || demandes.has(id)) return;
  demandes.add(id);
  file.add(id);
  minuteur ??= setTimeout(() => void envoyer(), REGROUPEMENT_MS);
}

async function envoyer() {
  minuteur = null;
  const lot = [...file];
  file.clear();
  for (let i = 0; i < lot.length; i += TRANCHE) {
    const tranche = lot.slice(i, i + TRANCHE);
    const lus = (await storeAbonnements(tranche)) ?? (modeDemo() ? abonnementsFictifs(tranche) : null);
    if (!lus) continue;
    const suite = new Map(connus.value);
    for (const [id, subs] of Object.entries(lus)) suite.set(cle(id), subs);
    connus.value = suite;
  }
}

/** Les abonnements connus d'un jeu ; vide tant qu'ils ne sont pas arrivés. */
export function abonnementsDe(gameId: string | null | undefined): Abonnement[] {
  return gameId ? (connus.value.get(cle(gameId)) ?? []) : [];
}

/**
 * Le Game Pass, sous le nom que lui donne le comparateur (« Game Pass » aujourd'hui) : un
 * découpage par formule (« PC Game Pass »…) le garderait reconnu.
 */
export const estGamePass = (a: Abonnement) => /game\s*pass/i.test(a.name);

// --- Données fictives (preview web hors Tauri) ---

/** Quelques jeux de la Boutique de démonstration, dans des abonnements où ils ont figuré. */
const FICTIFS: Record<string, Abonnement[]> = {
  m6: [{ id: 6, name: "Game Pass", leaving: null }],
  m8: [{ id: 6, name: "Game Pass", leaving: null }],
  "018d937f-09dd-729b-88aa-5496f800b3bd": [{ id: 6, name: "Game Pass", leaving: null }],
  "018d937f-15f9-7056-8edf-2e8fa4b8f357": [
    { id: 6, name: "Game Pass", leaving: new Date(Date.now() + 40 * 86_400_000).toISOString() },
    { id: 7, name: "EA Play", leaving: null },
  ],
};

function abonnementsFictifs(ids: string[]): Record<string, Abonnement[]> {
  return Object.fromEntries(ids.map((id) => [id, FICTIFS[id] ?? []]));
}
