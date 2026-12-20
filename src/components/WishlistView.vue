<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useWishlist } from "../composables/useWishlist";
import { useSortiesWishlist } from "../composables/useSortiesWishlist";
import { usePreferences } from "../composables/usePreferences";
import { useReprise } from "../composables/useReprise";
import { useStore } from "../composables/useStore";
import { useTorii } from "../composables/useTorii";
import { useUi } from "../composables/useUi";
import { formatPrix } from "../lib/format";
import { t } from "../i18n";
import { gradientFor } from "../lib/covers";
import type { WishlistItem } from "../types";
import { ouvrirPage } from "../composables/usePageWeb";
import ChampRecherche from "./ChampRecherche.vue";
import CalendrierSorties from "./CalendrierSorties.vue";
import BandeauAbonnement from "./BandeauAbonnement.vue";
import PrixReleves from "./PrixReleves.vue";
import SourcePrix from "./SourcePrix.vue";
import { MODE_WEB } from "../lib/mode";

const { items, loading, loaded, steamConnected, indisponible, onSaleCount, refresh } = useWishlist();
const { openProduct } = useStore();
const { openSettings, showStore } = useUi();
const { prefs } = usePreferences();
const { connected, openSignIn } = useTorii();
const sorties = useSortiesWishlist();
const { enAttente } = useReprise();

/** « Actualiser » relit aussi les dates de sortie : un report se voit sans relancer Torii. */
function actualiser() {
  sorties.oublier();
  void refresh();
}

onMounted(() => {
  if (!loaded.value) void refresh();
});

const failed = ref(new Set<string>());
function onImgError(url: string | null) {
  if (url) failed.value = new Set(failed.value).add(url);
}

/**
 * Jaquette à afficher : capsule Steam d'abord, puis la boxart ITAD de repli.
 * 🔑 Plus de la moitié des jeux d'une wishlist (nouveautés, jeux pas encore sortis)
 * n'ont pas de `library_600x900` sur le CDN Steam : sans ce repli, ils s'affichaient
 * en dégradé alors que leur fiche produit, elle, avait bien un visuel.
 */
function coverSrc(it: WishlistItem): string | null {
  const urls = [it.coverUrl, it.coverFallbackUrl].filter(
    (u): u is string => !!u && !failed.value.has(u),
  );
  return urls[0] ?? null;
}

/** Clic sur un jeu : fiche Boutique de Torii si connue, sinon page Steam. */
function open(it: WishlistItem) {
  if (it.gameId) openProduct(it.gameId);
  else ouvrirPage(`https://store.steampowered.com/app/${it.appId}`);
}
/**
 * Recherche LOCALE, comme dans « En commun ». Celle du bandeau filtre la bibliotheque, or
 * une wishlist ne contient par definition que des jeux qu on ne possede PAS : elle n avait
 * aucune chance d y trouver quoi que ce soit.
 */
const query = ref("");
const visibles = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter((it) => it.title.toLowerCase().includes(q));
});

/** Le prix actuel touche-t-il (à ~1 %) le plus bas historique ? */
function atLow(it: WishlistItem): boolean {
  return it.price != null && it.historyLow != null && it.price <= it.historyLow * 1.01;
}
</script>

<template>
  <div class="wl">
    <div class="sec-head">
      <!-- La wishlist s'ouvre depuis la Boutique : on y retourne d'ici, ou par son onglet. -->
      <button class="chip back" :title="t('boutique.wishlist.retour')" @click="showStore()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 6l-6 6 6 6" /></svg>
        {{ t("boutique.titre") }}
      </button>
      <h2>{{ t("boutique.wishlist.titre") }}</h2>
      <span v-if="!MODE_WEB || connected" class="n">{{ t("bibliotheque.jeux", { n: visibles.length }) }}</span>
      <!-- Le compte des promos porte sur la wishlist entiere : on le cache pendant une
           recherche, ou il contredirait le nombre affiche juste a cote. -->
      <span v-if="onSaleCount && !query.trim()" class="n sale">{{ t("boutique.wishlist.enPromo", { n: onSaleCount }) }}</span>
      <span v-if="loading" class="spin" :title="t('boutique.wishlist.actualisation')" />
      <span class="spacer" />
      <ChampRecherche
        v-if="items.length"
        v-model="query"
        :placeholder="t('boutique.wishlist.rechercher')"
        :libelle="t('boutique.wishlist.rechercherAide')"
      />
      <button
        v-if="items.length"
        class="chip calendrier"
        :class="{ active: prefs.wishlistCalendrier }"
        :aria-pressed="prefs.wishlistCalendrier"
        :aria-label="t('boutique.wishlist.calendrier.bouton')"
        :title="t('boutique.wishlist.calendrier.boutonAide')"
        @click="prefs.wishlistCalendrier = !prefs.wishlistCalendrier"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        <span class="libelle">{{ t("boutique.wishlist.calendrier.bouton") }}</span>
      </button>
      <button
        v-if="!MODE_WEB || connected"
        class="chip refresh"
        :disabled="loading"
        :aria-label="t('boutique.wishlist.actualiser')"
        :title="t('boutique.wishlist.actualiser')"
        @click="actualiser()"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5" /></svg>
        <span class="libelle">{{ t("boutique.wishlist.actualiser") }}</span>
      </button>
    </div>

    <PrixReleves v-if="items.length" :jeux="items" :attente="enAttente('wishlist')" />

    <!-- Web, sans compte : la wishlist vit sur le compte -->
    <div v-if="MODE_WEB && !connected" class="empty">
      <p>{{ t("web.visiteur.wishlist") }}</p>
      <button class="btn-connect" @click="openSignIn()">{{ t("comptes.torii.creerOuConnecter") }}</button>
    </div>

    <!-- Steam non connecté -->
    <div v-else-if="loaded && !steamConnected" class="empty">
      <p>{{ t("boutique.wishlist.connecterSteam") }}</p>
      <button class="btn-connect" @click="openSettings()">{{ t("boutique.wishlist.ouvrirReglages") }}</button>
    </div>

    <!-- Chargement initial -->
    <div v-else-if="!loaded && loading" class="empty">
      <span class="spin big" />
      <p>{{ t("boutique.wishlist.recuperation") }}</p>
      <p class="dim">{{ t("boutique.wishlist.premiereFois") }}</p>
    </div>

    <!-- Panne : rien à montrer, et on dit pourquoi (pas « wishlist vide ») -->
    <div v-else-if="loaded && indisponible && !items.length" class="empty">
      <p>{{ t("boutique.wishlist.indisponible") }}</p>
      <p class="dim">{{ enAttente("wishlist") ? t("boutique.repriseAuto") : t("boutique.indisponibleAide") }}</p>
    </div>

    <!-- Vide -->
    <div v-else-if="loaded && !items.length" class="empty">
      <template v-if="MODE_WEB">
        <p>{{ t("boutique.wishlist.videWeb") }}</p>
        <p class="dim">{{ t("boutique.wishlist.videWebAide") }}</p>
      </template>
      <p v-else>{{ t("boutique.wishlist.vide") }}</p>
    </div>

    <div v-else-if="!visibles.length" class="empty">
      <p>{{ t("boutique.wishlist.aucunResultat", { requete: query.trim() }) }}</p>
    </div>

    <CalendrierSorties
      v-else-if="prefs.wishlistCalendrier"
      :items="visibles"
      :cover-src="coverSrc"
      @open="open"
      @img-error="onImgError"
    />

    <div v-else class="grid">
      <button
        v-for="it in visibles"
        :key="it.gameId || it.appId"
        class="card cover-card"
        @click="open(it)"
      >
        <div class="cover" :style="{ background: gradientFor(it.gameId || String(it.appId)) }">
          <img
            v-if="coverSrc(it)"
            :key="coverSrc(it)!"
            class="cover-img"
            :src="coverSrc(it)!"
            alt=""
            loading="lazy"
            @error="onImgError(coverSrc(it))"
          />
          <BandeauAbonnement :game-id="it.gameId" />
          <span v-if="it.savings > 0" class="badge">-{{ it.savings }}%</span>
          <span class="cover-scrim" />
          <span class="cover-title">{{ it.title || t("boutique.wishlist.jeuSteam") }}</span>
        </div>
        <div class="meta">
          <div v-if="it.price != null" class="price-row">
            <span class="price" :class="{ low: atLow(it) }">{{ formatPrix(it.price, it.currency) }}</span>
            <span v-if="it.savings > 0 && it.normalPrice" class="was">{{ formatPrix(it.normalPrice, it.currency) }}</span>
            <span v-if="it.storeName" class="store">{{ it.storeName }}</span>
          </div>
          <div v-else class="price-row"><span class="soon">{{ t("boutique.wishlist.pasDOffre") }}</span></div>
          <div v-if="atLow(it)" class="hist at-low" :title="t('boutique.wishlist.auPlusBasAide')">
            {{ t("boutique.wishlist.auPlusBas") }}
          </div>
          <div v-else-if="it.historyLow != null" class="hist">
            {{ t("prix.plusBas", { prix: formatPrix(it.historyLow, it.currency) }) }}
          </div>
        </div>
      </button>
    </div>

    <SourcePrix v-if="items.length" class="source-prix" />
  </div>
</template>

<style scoped>
.wl { min-width: 0; }
.source-prix { margin: 34px 0 8px; }
.sec-head { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; }
.sec-head h2 { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
.sec-head .n { font-family: var(--mono); font-size: 13px; color: var(--text-faint); white-space: nowrap; }
.sec-head .n.sale { color: #3ad07f; }
.sec-head .spacer { flex: 1; }
.back { display: inline-flex; align-items: center; gap: 6px; }
.back svg { width: 16px; height: 16px; }
.chip.refresh {
  display: inline-flex; align-items: center; gap: 6px; padding: 6px 13px; border-radius: 99px; font-size: 12.5px;
  color: var(--text-dim); background: var(--surface); border: 1px solid var(--border);
}
.chip.refresh svg { width: 14px; height: 14px; }
.chip.calendrier { display: inline-flex; align-items: center; gap: 6px; }
.chip.calendrier svg { width: 14px; height: 14px; }
.chip.refresh:hover:not(:disabled) { color: var(--text); border-color: var(--border-strong); }
.chip.refresh:disabled { opacity: 0.6; }
.spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--border-strong); border-top-color: var(--accent); animation: spin 0.7s linear infinite; display: inline-block; }
.spin.big { width: 26px; height: 26px; border-width: 3px; margin-bottom: 14px; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Même grille que la Boutique ; le fond de carte vient de `.cover-card` (style.css). */
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: 22px 20px; }

.meta { display: flex; flex-direction: column; gap: 4px; padding: 0 2px; }
.price-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.price { font-family: var(--mono); font-size: 15px; font-weight: 700; color: var(--text); }
.price.low { color: #3ad07f; }
.was { font-family: var(--mono); font-size: 11.5px; color: var(--text-faint); text-decoration: line-through; }
.store { font-size: 12px; color: var(--text-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.soon { font-size: 12.5px; color: var(--text-faint); font-style: italic; }
.hist { font-family: var(--mono); font-size: 11px; color: var(--text-faint); }
.hist.at-low { color: #3ad07f; }

.empty { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 70px 0; text-align: center; color: var(--text-faint); font-size: 14px; }
.empty p { margin: 3px 0; }
.empty .dim { font-size: 12.5px; opacity: 0.8; }
.btn-connect { margin-top: 14px; padding: 9px 18px; border-radius: 11px; background: var(--accent); color: var(--accent-ink); border: none; font-weight: 600; font-size: 13.5px; }
.btn-connect:hover { background: var(--accent-hover); }

/* Téléphone : l'en-tête passe sur deux lignes (retour, titre et compteurs ; puis la recherche
   et les deux boutons, réduits à leur icône), et la grille sur deux colonnes, comme celle de la
   Boutique. Sur une ligne, la recherche et les boutons sortaient de l'écran. */
@media (max-width: 620px) {
  .sec-head { flex-wrap: wrap; row-gap: 12px; margin-bottom: 16px; }
  .sec-head .spacer { flex-basis: 100%; height: 0; }
  .sec-head :deep(.recherche) { flex: 1 1 auto; width: auto; }
  .chip.calendrier, .chip.refresh { padding: 0; width: 36px; height: 36px; justify-content: center; flex: none; }
  .chip.calendrier svg, .chip.refresh svg { width: 16px; height: 16px; }
  .chip .libelle { display: none; }
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
  .price-row { gap: 2px 6px; }
}
</style>
