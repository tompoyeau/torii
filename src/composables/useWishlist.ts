import { computed, ref } from "vue";
import { MODE_WEB } from "../lib/mode";
import { getSettings, modeDemo, wishlistAll } from "../lib/tauri";
import type { WishlistItem } from "../types";
import { useReprise } from "./useReprise";
import { useUi } from "./useUi";

const { suivre } = useReprise();

// État partagé (singleton).
const items = ref<WishlistItem[]>([]);
const loading = ref(false);
const loaded = ref(false);
/** Sur le web, la wishlist ne dépend pas de Steam : elle vit sur le compte Torii. */
const steamConnected = ref(MODE_WEB);
/** Le dernier rafraîchissement a échoué (comparateur ou Steam injoignable). */
const indisponible = ref(false);

let reqToken = 0;

/**
 * Charge (ou recharge) la wishlist enrichie de prix : Steam et les jeux suivis dans Torii.
 * `discret` : sans indicateur de chargement (prix de secours à rafraîchir).
 */
async function refresh(discret = false) {
  if (!discret) loading.value = true;
  const token = ++reqToken;
  const [list, settings] = await Promise.all([wishlistAll(), getSettings()]);
  if (token !== reqToken) return; // un rafraîchissement plus récent a pris le relais
  if (settings) steamConnected.value = settings.steamConnected;
  indisponible.value = false;
  if (list) {
    items.value = list;
  } else if (modeDemo()) {
    // Hors Tauri (preview) : données fictives pour la maquette.
    items.value = MOCK;
    steamConnected.value = true;
  } else {
    // ⚠️ Dans l'application, une panne garde la liste déjà affichée et le dit : elle
    // affichait la wishlist de démonstration (Elden Ring, Baldur's Gate 3…) à la place.
    indisponible.value = true;
  }
  loaded.value = true;
  loading.value = false;
  await suivre("wishlist", {
    jeux: items.value,
    manque: !modeDemo() && (indisponible.value || items.value.some((i) => i.price == null)),
    relancer: () => refresh(true),
    // Ses promos ont aussi leur rayon dans la Boutique.
    affiche: () => ["wishlist", "store"].includes(useUi().section.value),
  });
}

/**
 * Marque la wishlist comme périmée : elle sera rechargée à sa prochaine ouverture.
 * Utilisé quand un revendeur est masqué/réaffiché — les prix sont choisis côté Rust,
 * donc ceux déjà en mémoire ne reflètent plus la liste d'exclusion.
 */
function invalidate() {
  loaded.value = false;
}

/** Retire un jeu de la liste affichée sans appel réseau (maj optimiste par id ITAD). */
function removeLocal(gameId: string) {
  if (!gameId) return;
  items.value = items.value.filter((i) => i.gameId !== gameId);
}

/**
 * Ajoute un jeu à la liste affichée sans appel réseau : item minimal (titre + jaquette),
 * prix « à venir » jusqu'au prochain rafraîchissement manuel / relance. Évite de rappeler
 * l'enrichissement ITAD (coûteux, rate-limité) à chaque ajout.
 */
function addLocal(item: { gameId: string; title: string; coverUrl?: string | null }) {
  if (!item.gameId || items.value.some((i) => i.gameId === item.gameId)) return;
  items.value = [
    {
      appId: 0,
      gameId: item.gameId,
      title: item.title,
      coverUrl: item.coverUrl ?? "",
      coverFallbackUrl: null,
      price: null,
      normalPrice: null,
      savings: 0,
      storeName: "",
      buyUrl: "",
      historyLow: null,
    },
    ...items.value,
  ];
}

export function useWishlist() {
  const onSaleCount = computed(() => items.value.filter((i) => i.savings > 0).length);
  return { items, loading, loaded, steamConnected, indisponible, onSaleCount, refresh, invalidate, removeLocal, addLocal };
}

// --- Données fictives (preview web hors Tauri) ---
function steamCover(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`;
}
const MOCK: WishlistItem[] = [
  { appId: 1245620, gameId: "w1", title: "Elden Ring", coverUrl: steamCover(1245620), price: 34.99, normalPrice: 59.99, savings: 42, storeName: "GreenManGaming", buyUrl: "#", historyLow: 29.99 },
  { appId: 1086940, gameId: "w2", title: "Baldur's Gate 3", coverUrl: steamCover(1086940), price: 44.99, normalPrice: 59.99, savings: 25, storeName: "Steam", buyUrl: "#", historyLow: 44.99 },
  { appId: 1091500, gameId: "w3", title: "Cyberpunk 2077", coverUrl: steamCover(1091500), price: 17.99, normalPrice: 59.99, savings: 70, storeName: "GOG", buyUrl: "#", historyLow: 14.99 },
  { appId: 292030, gameId: "w4", title: "The Witcher 3: Wild Hunt", coverUrl: steamCover(292030), price: 7.99, normalPrice: 39.99, savings: 80, storeName: "GOG", buyUrl: "#", historyLow: 6.79 },
  // Jeu à venir : pas de capsule `library_600x900` sur le CDN Steam (404) → la
  // jaquette de repli ITAD prend le relais. Cas réel, gardé dans la maquette.
  { appId: 2075800, gameId: "01964d1d-d815-72b0-b6fc-74f5633798cd", title: "STAR WARS Zero Company", coverUrl: steamCover(2075800), coverFallbackUrl: "https://assets.isthereanydeal.com/01964d1d-d815-72b0-b6fc-74f5633798cd/boxart.jpg", price: null, normalPrice: null, savings: 0, storeName: "", buyUrl: "", historyLow: null },
  // Jeux fictifs, pas encore sortis : de quoi remplir le calendrier des sorties de la démo
  // (dates dans `useSortiesWishlist`, relatives au jour où on la regarde).
  { appId: 9000001, gameId: "w6", title: "Nébuleuse", coverUrl: "", price: null, normalPrice: null, savings: 0, storeName: "", buyUrl: "", historyLow: null },
  { appId: 9000002, gameId: "w7", title: "Les Lanternes de Kōri", coverUrl: "", price: null, normalPrice: null, savings: 0, storeName: "", buyUrl: "", historyLow: null },
  { appId: 9000003, gameId: "w8", title: "Hollow Tide", coverUrl: "", price: null, normalPrice: null, savings: 0, storeName: "", buyUrl: "", historyLow: null },
  { appId: 9000004, gameId: "w9", title: "Ferraille & Fils", coverUrl: "", price: null, normalPrice: null, savings: 0, storeName: "", buyUrl: "", historyLow: null },
];
