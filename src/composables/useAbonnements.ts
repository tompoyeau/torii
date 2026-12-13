import { shallowRef } from "vue";
import { modeDemo, storeAbonnements, storeFormulesGamePass } from "../lib/tauri";
import type { Abonnement, FormuleGamePass, JeuGamePass } from "../types";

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

// --- Formules du Game Pass (fiche seulement) ---

/**
 * Les formules du Game Pass d'un jeu (Essential, Premium, Ultimate, PC), selon Microsoft.
 *
 * Demandées par la fiche seule, une fois que le comparateur a dit le jeu dans le Game Pass :
 * jamais par les cartes. Une fois par session et par jeu, même si l'appel échoue : la fiche
 * garde alors « Inclus dans le Game Pass », sans formule.
 */
const formulesConnues = shallowRef<ReadonlyMap<string, { formules: FormuleGamePass[]; produitPc: string | null }>>(new Map());
const formulesDemandees = new Set<string>();

const FORMULES: readonly FormuleGamePass[] = ["essential", "premium", "ultimate", "pc"];

/** Les noms tels que Microsoft les affiche : ce sont des noms de produit, pas des mots à traduire. */
export const NOMS_FORMULES: Record<FormuleGamePass, string> = {
  essential: "Essential",
  premium: "Premium",
  ultimate: "Ultimate",
  pc: "PC Game Pass",
};

export async function demanderFormules(gameId: string | null | undefined, titre: string | null | undefined) {
  const id = gameId ? cle(gameId) : "";
  const nom = titre?.trim() ?? "";
  if (!id || !nom || formulesDemandees.has(id)) return;
  formulesDemandees.add(id);
  const lues = (await storeFormulesGamePass(nom)) ?? (modeDemo() ? formulesFictives(id) : null);
  if (!lues) return;
  const suite = new Map(formulesConnues.value);
  // Dans l'ordre des paliers, et rien d'inconnu : la liste vient d'un service qui peut changer.
  suite.set(id, { formules: FORMULES.filter((f) => lues.formules.includes(f)), produitPc: lues.produitPc });
  formulesConnues.value = suite;
}

/** Les formules connues d'un jeu ; vide tant qu'elles ne sont pas arrivées, ou si Microsoft ne le trouve pas. */
export function formulesDe(gameId: string | null | undefined): FormuleGamePass[] {
  return gameId ? (formulesConnues.value.get(cle(gameId))?.formules ?? []) : [];
}

/** Le produit à ouvrir dans l'appli Xbox pour installer ce jeu par le PC Game Pass, s'il y est. */
export function produitPcDe(gameId: string | null | undefined): string | null {
  return gameId ? (formulesConnues.value.get(cle(gameId))?.produitPc ?? null) : null;
}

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

/** Les formules des jeux fictifs dans le Game Pass, une par cas d'affichage. */
const FORMULES_FICTIVES: Record<string, FormuleGamePass[]> = {
  m6: ["essential", "premium", "ultimate", "pc"],
  m8: ["ultimate", "pc"],
  "018d937f-09dd-729b-88aa-5496f800b3bd": ["premium", "ultimate", "pc"],
  "018d937f-15f9-7056-8edf-2e8fa4b8f357": ["essential", "premium", "ultimate", "pc"],
};

function formulesFictives(id: string): JeuGamePass {
  const formules = FORMULES_FICTIVES[id] ?? [];
  return { formules, produitPc: formules.includes("pc") ? "demo" : null };
}

function abonnementsFictifs(ids: string[]): Record<string, Abonnement[]> {
  return Object.fromEntries(ids.map((id) => [id, FICTIFS[id] ?? []]));
}
