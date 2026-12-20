import { t } from "../i18n";
import { ref, watch } from "vue";
import { MODE_WEB } from "../lib/mode";
import { wishlistAdd, wishlistIds, wishlistRemove, wishlistSync } from "../lib/tauri";
import { sessionPresente } from "../lib/web";
import { showToast } from "./useToast";
import { useTorii } from "./useTorii";
import { useWishlist } from "./useWishlist";

/**
 * État de la wishlist Torii (universelle) pour les boutons « ♥ » de la Boutique.
 * On garde l'ensemble des ids ITAD wishlistés ; l'ajout/retrait est optimiste et
 * pousse en bonus vers Steam côté backend quand le jeu y existe.
 *
 * Elle suit le compte Torii : sur le web, le compte EST la wishlist (`lib/web.ts`) ; sur le PC,
 * `suivreWishlistDuCompte` aligne le fichier local sur lui (`wishlist_compte.rs`).
 */
const ids = ref<Set<string>>(new Set());
let loaded = false;
/**
 * Basculements faits par l'utilisateur avant que la liste du disque ne soit revenue.
 * Sans ça, un clic sur ♥ dans la première seconde était écrasé par `ensureLoaded`
 * (qui lisait un état antérieur à l'ajout) et le cœur se re-vidait tout seul.
 */
const pending = new Map<string, boolean>();

async function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const disk = new Set(await wishlistIds());
  for (const [id, on] of pending) {
    if (on) disk.add(id);
    else disk.delete(id);
  }
  ids.value = disk;
}

function isWishlisted(id: string): boolean {
  return ids.value.has(id);
}

/** Remet le cœur comme avant : le web n'a pas pu l'enregistrer sur le compte. */
function annuler(id: string, etaitLa: boolean) {
  const next = new Set(ids.value);
  if (etaitLa) next.add(id);
  else next.delete(id);
  ids.value = next;
  pending.set(id, etaitLa);
  // La page Wishlist a déjà bougé : elle se relira à sa prochaine ouverture.
  useWishlist().invalidate();
  showToast(t("boutique.wishlist.echec"));
}

interface JeuSuivi {
  gameId: string;
  title: string;
  coverUrl?: string | null;
}

/** Web, sans compte : le jeu dont on a cliqué le cœur, ajouté dès que la connexion aboutit. */
let apresConnexion: JeuSuivi | null = null;

async function toggle(item: JeuSuivi) {
  const id = item.gameId;
  if (!id) return;
  if (MODE_WEB && !sessionPresente()) {
    apresConnexion = item;
    useTorii().openSignIn();
    return;
  }
  // La page Wishlist (liste enrichie de prix) reflète l'ajout/retrait tout de suite,
  // en local — SANS rappeler l'enrichissement ITAD (coûteux et rate-limité, cf. 429).
  const { removeLocal, addLocal } = useWishlist();
  const next = new Set(ids.value);
  if (next.has(id)) {
    next.delete(id);
    ids.value = next;
    pending.set(id, false);
    removeLocal(id); // disparition immédiate de la grille
    if (!(await wishlistRemove(id))) return annuler(id, true);
    showToast(t("boutique.wishlist.retire", { titre: item.title }));
  } else {
    next.add(id);
    ids.value = next;
    pending.set(id, true);
    addLocal(item); // apparition immédiate (prix « à venir » jusqu'au prochain refresh)
    // Le retour dit si le jeu a AUSSI été poussé vers la vraie wishlist Steam : autant
    // le dire, plutôt qu'un « ajouté » qui laissait croire que Steam avait suivi.
    const onSteam = await wishlistAdd(id, item.title, item.coverUrl ?? null);
    if (onSteam === null) return annuler(id, false);
    showToast(
      onSteam
        ? t("boutique.wishlist.ajouteSteam", { titre: item.title })
        : t("boutique.wishlist.ajoute", { titre: item.title }),
    );
  }
}

export function useToriiWishlist() {
  void ensureLoaded();
  return { ids, isWishlisted, toggle };
}

// --- Le compte, sur le PC ------------------------------------------------------------

/** On ne redemande pas la wishlist du compte à chaque retour sur la fenêtre. */
const INTERVALLE_MS = 60_000;

let enCours: Promise<void> | null = null;

/** Une synchronisation à la fois : deux fusions croisées appliqueraient deux fois les mêmes changements. */
function synchroniser(): Promise<void> {
  enCours ??= (async () => {
    try {
      if (!(await wishlistSync())) return;
      // Un cœur posé ou retiré ailleurs : les cœurs et la page Wishlist se relisent.
      const disque = new Set(await wishlistIds());
      pending.clear();
      ids.value = disque;
      const wishlist = useWishlist();
      if (wishlist.loaded.value) void wishlist.refresh();
    } finally {
      enCours = null;
    }
  })();
  return enCours;
}

/**
 * Sur le web, il n'y a pas de copie locale à aligner : la wishlist se lit quand un visiteur se
 * connecte, et le cœur qui l'a amené là se pose.
 */
function suivreLaConnexion() {
  const { connected, signInOpen } = useTorii();
  watch(connected, async (oui) => {
    if (!oui) return;
    const demande = apresConnexion;
    apresConnexion = null;
    loaded = false;
    await ensureLoaded();
    const wishlist = useWishlist();
    if (wishlist.loaded.value) await wishlist.refresh();
    if (demande && !isWishlisted(demande.gameId)) await toggle(demande);
  });
  // Fenêtre refermée sans se connecter : on oublie ce cœur.
  watch(signInOpen, (ouverte) => {
    if (!ouverte && !connected.value) apresConnexion = null;
  });
}

/**
 * À appeler une fois, au démarrage de l'interface.
 *
 * La synchronisation part à la connexion au compte, puis au retour sur la fenêtre : un cœur posé
 * sur le téléphone se retrouve sur le PC (et dans la wishlist Steam) quand on y revient.
 */
export function suivreWishlistDuCompte() {
  if (MODE_WEB) return suivreLaConnexion();
  const { account } = useTorii();

  let dernier = 0;
  const lancer = () => {
    dernier = Date.now();
    void synchroniser();
  };

  watch(
    () => account.value?.id ?? null,
    (id) => {
      if (id) lancer();
    },
    { immediate: true },
  );

  const auRetour = () => {
    if (document.visibilityState !== "visible" || !account.value) return;
    if (Date.now() - dernier < INTERVALLE_MS) return;
    lancer();
  };
  document.addEventListener("visibilitychange", auRetour);
  window.addEventListener("focus", auRetour);
}
