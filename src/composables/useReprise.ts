import { computed, ref, shallowReactive, watch } from "vue";
import { delaiAvantReprise, plusAncienReleve, type AvecReleve } from "../lib/reprise";
import { storeReprise } from "../lib/tauri";

/**
 * Le comparateur de prix n'a pas tout donné : on affiche ce qu'on a, et on redemande tout seul
 * ce qui manque quand il répond de nouveau (singleton).
 *
 * 🔑 RIEN À FAIRE POUR L'UTILISATEUR. La clé du comparateur est commune à tous les utilisateurs
 * de Torii et sature par moments : l'écran disait « Réessaie dans une minute », et c'était à lui
 * de compter. Le délai vient du comparateur lui-même (`store_reprise`).
 *
 * ⚠️ Un seul rechargement à la fois, et seulement pour un écran affiché : repartir tous
 * ensemble, ou pour une page que personne ne regarde, referait saturer le comparateur.
 */

interface Attente {
  essais: number;
  minuteur?: ReturnType<typeof setTimeout>;
  arreter?: () => void;
}

const attentes = shallowReactive(new Map<string, Attente>());

/** Fenêtre réduite, rangée près de l'horloge, ou onglet en arrière-plan. */
const pageVisible = ref(typeof document === "undefined" || !document.hidden);
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => (pageVisible.value = !document.hidden));
}

/** Les rechargements se suivent : chacun attend la fin du précédent. */
let file: Promise<unknown> = Promise.resolve();

interface Suivi {
  /** Les jeux affichés : ceux qui portent un `releve` sont à rafraîchir. */
  jeux: readonly AvecReleve[];
  /** Des prix manquent peut-être (liste vide, jeu sans offre) : seul `store_reprise` tranche. */
  manque: boolean;
  /** Recharge sans rien effacer à l'écran. Doit se terminer par un nouvel appel à `suivre`. */
  relancer: () => Promise<unknown>;
  /** Cet écran est-il affiché ? Sinon, le rechargement attend qu'il le soit. */
  affiche: () => boolean;
}

/**
 * À appeler après chaque chargement : prévoit un nouvel essai s'il manque quelque chose, oublie
 * le précédent sinon. Rend `true` si un essai est prévu.
 */
async function suivre(cle: string, { jeux, manque, relancer, affiche }: Suivi): Promise<boolean> {
  const perime = plusAncienReleve(jeux) !== null;
  const annonce = perime || manque ? await storeReprise() : 0;
  const avant = attentes.get(cle);
  oublier(cle);
  if (!perime && annonce <= 0) return false;

  const attente: Attente = { essais: (avant?.essais ?? -1) + 1 };
  attentes.set(cle, attente);
  // Un peu de hasard : tous les Torii ouverts ne doivent pas revenir à la même seconde.
  const delai = delaiAvantReprise(annonce, attente.essais) + Math.random() * 3;
  attente.minuteur = setTimeout(() => {
    const essayer = () => {
      file = file.then(async () => {
        if (attentes.get(cle) !== attente) return; // rechargé ou fermé entre-temps
        try {
          await relancer();
        } catch (err) {
          console.error("[torii] reprise impossible", err);
        }
      });
    };
    const pret = computed(() => pageVisible.value && affiche());
    if (pret.value) return essayer();
    attente.arreter = watch(pret, (ok) => {
      if (!ok) return;
      attente.arreter?.();
      essayer();
    });
  }, delai * 1000);
  return true;
}

/** Plus rien à attendre pour cet écran (fiche fermée, nouvelle recherche). */
function oublier(cle: string) {
  const attente = attentes.get(cle);
  if (!attente) return;
  clearTimeout(attente.minuteur);
  attente.arreter?.();
  attentes.delete(cle);
}

/** Un nouvel essai est-il prévu pour un écran dont la clé commence ainsi ? (réactif) */
function enAttente(...debuts: string[]): boolean {
  return [...attentes.keys()].some((cle) => debuts.some((debut) => cle.startsWith(debut)));
}

export function useReprise() {
  return { suivre, oublier, enAttente };
}
