import { ref, shallowRef, watch } from "vue";
import { catalogueDeDemo } from "../data/gamePassMock";
import { langueCourante } from "../i18n";
import { regionCourante } from "../i18n/regions";
import { gamepassCatalogue, gamepassFiches, modeDemo } from "../lib/tauri";
import type { JeuCatalogue, SelectionsGamePass } from "../types";

/**
 * Le catalogue du PC Game Pass (singleton), pour la page « Game Pass » de la Boutique.
 *
 * 🔑 AU FUR ET À MESURE. La liste arrive d'abord, puis les fiches manquantes par paquets, les
 * sélections du haut de page en tête : la première visite se remplit sous les yeux au lieu de
 * faire attendre. Ensuite, Rust a tout gardé et la liste revient complète d'un coup.
 */
const etat = ref<"vide" | "chargement" | "pret" | "echec">("vide");
const jeux = shallowRef<ReadonlyMap<string, JeuCatalogue>>(new Map());
const selections = shallowRef<SelectionsGamePass>({ ajouts: [], departs: [], populaires: [] });
/** Nombre de jeux du catalogue, fiches pas encore arrivées comprises. */
const total = ref(0);
/** Des fiches arrivent encore. */
const remplissage = ref(false);
/** Le Store n'a pas donné toutes les fiches. */
const incomplet = ref(false);

/** Le catalogue change quelques fois par mois : relu si Torii reste ouvert longtemps. */
const DUREE = 12 * 3600_000;
const PAQUET = 60;
const EN_PARALLELE = 3;
/** Au-delà, le Store est en panne : inutile d'attendre chaque paquet. */
const MAX_ECHECS = 2;

let jeton = 0;
let luA = 0;

async function charger() {
  const moi = ++jeton;
  if (etat.value !== "pret") etat.value = "chargement";
  const lu = (await gamepassCatalogue()) ?? (modeDemo() ? catalogueDeDemo() : null);
  if (moi !== jeton) return;
  if (!lu) {
    if (etat.value !== "pret") etat.value = "echec";
    return;
  }
  luA = Date.now();
  total.value = lu.tous.length;
  selections.value = { ajouts: lu.ajouts, departs: lu.departs, populaires: lu.populaires };
  jeux.value = new Map(lu.jeux.map((j) => [j.id, j]));
  etat.value = "pret";
  await completer(moi, lu.tous);
}

async function completer(moi: number, tous: string[]) {
  const { ajouts, departs, populaires } = selections.value;
  const manquants = [...new Set([...ajouts, ...departs, ...populaires, ...tous])].filter((id) => !jeux.value.has(id));
  const paquets: string[][] = [];
  for (let i = 0; i < manquants.length; i += PAQUET) paquets.push(manquants.slice(i, i + PAQUET));
  let echecs = 0;
  incomplet.value = false;
  remplissage.value = paquets.length > 0;
  const suivre = async () => {
    while (moi === jeton && echecs < MAX_ECHECS) {
      const paquet = paquets.shift();
      if (!paquet) return;
      const fiches = await gamepassFiches(paquet);
      if (moi !== jeton) return;
      if (!fiches) {
        echecs++;
        continue;
      }
      const suite = new Map(jeux.value);
      for (const j of fiches) suite.set(j.id, j);
      jeux.value = suite;
    }
  };
  await Promise.all(Array.from({ length: EN_PARALLELE }, suivre));
  if (moi !== jeton) return;
  remplissage.value = false;
  incomplet.value = echecs > 0;
  if (!jeux.value.size) etat.value = "echec";
}

/** À l'ouverture de la page : lit le catalogue s'il manque, est incomplet ou date. */
function ouvrir() {
  if (etat.value === "chargement" || remplissage.value) return;
  if (etat.value === "pret" && !incomplet.value && Date.now() - luA < DUREE) return;
  void charger();
}

// Le catalogue dépend de la région, et les titres de la langue.
watch([langueCourante, regionCourante], () => {
  if (etat.value === "vide") return;
  etat.value = "vide";
  jeux.value = new Map();
  void charger();
});

export function useCatalogueGamePass() {
  return { etat, jeux, selections, total, remplissage, incomplet, ouvrir, reessayer: () => void charger() };
}
