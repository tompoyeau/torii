import { watch } from "vue";
import { MODE_WEB } from "../lib/mode";
import { horsLauncherSync } from "../lib/tauri";
import { useTorii } from "./useTorii";

/**
 * Les jeux hors launcher (ajoutés à la main, détectés) suivent le compte Torii : retrouvés après
 * une réinstallation de Windows ou sur un autre PC (`hors_launcher_compte.rs`).
 *
 * Sur le PC seulement. Le web n'a pas de copie à aligner : il voit ces jeux dans la
 * bibliothèque que le PC dépose.
 */

/** On ne redemande pas la liste du compte à chaque retour sur la fenêtre. */
const INTERVALLE_MS = 60_000;
/** Un changement ici part un peu après : une rafale de modifications ne fait qu'un envoi. */
const DELAI_ENVOI_MS = 3_000;

let enCours: Promise<void> | null = null;
let relancer = false;
let dernier = 0;
let minuterie: ReturnType<typeof setTimeout> | null = null;

/**
 * Une synchronisation à la fois : deux fusions croisées appliqueraient deux fois les mêmes
 * changements. Un changement demandé pendant qu'une tourne en relance une derrière elle.
 */
function synchroniser(): Promise<void> {
  if (enCours) {
    relancer = true;
    return enCours;
  }
  dernier = Date.now();
  enCours = (async () => {
    try {
      // La bibliothèque recomposée arrive d'elle-même (`library-updated`) si quelque chose a changé.
      await horsLauncherSync();
    } finally {
      enCours = null;
      if (relancer) {
        relancer = false;
        void synchroniser();
      }
    }
  })();
  return enCours;
}

/**
 * Un jeu hors launcher vient d'être ajouté, corrigé, localisé ou oublié sur ce PC : le compte
 * suivra dans quelques secondes. Sans session, l'appel ne fait rien.
 */
export function signalerJeuxHorsLauncher() {
  if (MODE_WEB) return;
  if (minuterie) clearTimeout(minuterie);
  minuterie = setTimeout(() => {
    minuterie = null;
    void synchroniser();
  }, DELAI_ENVOI_MS);
}

/**
 * À appeler une fois, au démarrage de l'interface. La synchronisation part à la connexion au
 * compte, puis au retour sur la fenêtre (au plus une fois par minute).
 */
export function suivreJeuxHorsLauncherDuCompte() {
  if (MODE_WEB) return;
  const { account } = useTorii();

  watch(
    () => account.value?.id ?? null,
    (id) => {
      if (id) void synchroniser();
    },
    { immediate: true },
  );

  const auRetour = () => {
    if (document.visibilityState !== "visible" || !account.value) return;
    if (Date.now() - dernier < INTERVALLE_MS) return;
    void synchroniser();
  };
  document.addEventListener("visibilitychange", auRetour);
  window.addEventListener("focus", auRetour);
}
