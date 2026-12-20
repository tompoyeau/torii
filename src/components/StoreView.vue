<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useStore, type StoreSort } from "../composables/useStore";
import { useStoreHome } from "../composables/useStoreHome";
import { useStoreCategories } from "../composables/useStoreCategories";
import { usePossession } from "../composables/usePossession";
import { useReprise } from "../composables/useReprise";
import { useQuandVisible } from "../composables/useQuandVisible";
import { useToriiWishlist } from "../composables/useToriiWishlist";
import { useImagesWishlist } from "../composables/useImagesWishlist";
import { useUi } from "../composables/useUi";
import { gradientFor } from "../lib/covers";
import { formatPrix } from "../lib/format";
import { libelleSortie } from "../lib/boutique";
import { etiquetteIntl, t } from "../i18n";
import type { StoreBrowseSort, StoreGridItem, StoreSuggestion } from "../types";
import BandeauAbonnement from "./BandeauAbonnement.vue";
import MenuCategories, { type OptionCategorie } from "./MenuCategories.vue";
import MenuChoix, { type OptionChoix } from "./MenuChoix.vue";
import PrixReleves from "./PrixReleves.vue";
import SourcePrix from "./SourcePrix.vue";
import StoreDealCard from "./StoreDealCard.vue";
import StoreGenres from "./StoreGenres.vue";
import StoreGiveaways from "./StoreGiveaways.vue";
import StoreHero from "./StoreHero.vue";
import StorePossede from "./StorePossede.vue";
import StoreRanking from "./StoreRanking.vue";
import StoreRow from "./StoreRow.vue";
import StoreShelfCard from "./StoreShelfCard.vue";
import StoreWishlistDeals from "./StoreWishlistDeals.vue";
import { MODE_WEB } from "../lib/mode";

const {
  items, loading, sort, query, activeQuery, suggestions, randomLoading, randomMode, hasMore, loadingMore, indisponible,
  setSort, runSearch, openProduct, pickRandom, fetchSuggestions, clearSuggestions, ensureDeals, loadMore, retryGrid,
} = useStore();
const { home, homeEtat, chargerAccueil, chargerRayon, rayon } = useStoreHome();
const { possession } = usePossession();
const { isWishlisted, toggle: toggleWishlist } = useToriiWishlist();
const cats = useStoreCategories();
const { showGamePass, showWishlist } = useUi();

onMounted(() => {
  void chargerAccueil();
  ensureDeals();
  void cats.chargerTags();
});

// --- Catégories ---

/** Des catégories cochées : leurs résultats remplacent l'accueil, comme une recherche. */
const enCategories = computed(() => cats.choisis.value.length > 0);

/** Le menu : les catégories cochées en tête, puis l'ordre de Steam (les plus employées d'abord). */
const optionsCategories = computed<OptionCategorie[]>(() => {
  const choisis = cats.choisis.value;
  const cochees = choisis.map((id) => ({ cle: id, nom: cats.noms.get(id) ?? `#${id}`, on: true }));
  const autres = cats.tags.value.filter((tag) => !choisis.includes(tag.id)).map((tag) => ({ cle: tag.id, nom: tag.nom, on: false }));
  return [...cochees, ...autres];
});

const libelleCategories = computed(() => {
  const choisis = cats.choisis.value;
  if (!choisis.length) return t("commun.categories.bouton");
  const premier = cats.noms.get(choisis[0]) ?? `#${choisis[0]}`;
  return choisis.length === 1 ? premier : `${premier} +${choisis.length - 1}`;
});

const TRIS_CATEGORIES: StoreBrowseSort[] = ["topSellers", "rating", "trending"];
const totalCategories = computed(() =>
  t("boutique.categories.total", { n: cats.total.value, nombre: cats.total.value.toLocaleString(etiquetteIntl.value) }),
);

/** Les tris, en menu déroulant (`MenuChoix`) comme dans la bibliothèque. */
const optionsTrisCategories = computed<OptionChoix<StoreBrowseSort>[]>(() =>
  TRIS_CATEGORIES.map((tri) => ({ cle: tri, nom: t(`boutique.categories.tris.${tri}`) })),
);
const SORTS = computed<OptionChoix<StoreSort>[]>(() => [
  { cle: "featured", nom: t("boutique.tris.featured") },
  { cle: "savings", nom: t("boutique.tris.savings") },
  { cle: "price", nom: t("boutique.tris.price") },
  { cle: "recent", nom: t("boutique.tris.recent") },
  { cle: "rating", nom: t("boutique.tris.rating") },
]);
const libelleTri = computed(() => SORTS.value.find((s) => s.cle === sort.value)?.nom ?? "");

// --- Accueil ---

function allerA(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** La vedette ne met jamais en avant un jeu qu'on a déjà. */
const vedette = computed(() =>
  (home.value?.featured ?? []).filter((j) => !possession(j.title, j.appId)).slice(0, 6),
);
/** Promos du moment : les vraies remises (les jeux offerts ont leur propre colonne). */
const promos = computed(() =>
  (home.value?.deals ?? []).filter((d) => d.price > 0 && d.savings >= 10).slice(0, 12),
);

const gratuitsEl = ref<HTMLElement | null>(null);
useQuandVisible(gratuitsEl, () => void chargerRayon("freeToPlay"));
const gratuits = computed(() => rayon("freeToPlay"));

// --- Prix de secours ---

/** Ce que l'écran montre en ce moment : c'est de ces prix-là qu'on dit l'heure. */
const { enAttente } = useReprise();
const affiches = computed(() => {
  if (enCategories.value) return cats.jeux.value;
  if (activeQuery.value) return items.value;
  return [...(home.value ? Object.values(home.value).flat() : []), ...items.value];
});
const prixAttendus = computed(() => {
  if (enCategories.value) return enAttente("categories");
  return activeQuery.value ? enAttente("grille") : enAttente("accueil", "grille", "rayon|");
});

// --- Autocomplétion ---
const suggestOpen = ref(false);
const activeIndex = ref(-1);
let debounce: ReturnType<typeof setTimeout> | undefined;

/** Saisie : ouvre le menu et rafraîchit les suggestions (débruité). */
function onInput() {
  suggestOpen.value = true;
  activeIndex.value = -1;
  clearTimeout(debounce);
  debounce = setTimeout(() => fetchSuggestions(query.value), 220);
}

/** Sélectionne une suggestion → ouvre directement sa fiche produit. */
function pick(s: StoreSuggestion) {
  suggestOpen.value = false;
  openProduct(s.gameId);
}

/** Lance la recherche complète (grille) et ferme le menu. Un titre et des catégories ne
    se combinent pas : la recherche par titre décoche tout. */
function submitSearch() {
  suggestOpen.value = false;
  if (query.value.trim()) cats.effacer();
  runSearch();
}

function closeSuggest() {
  suggestOpen.value = false;
  activeIndex.value = -1;
}

function onSearchKey(e: KeyboardEvent) {
  const list = suggestions.value;
  if (e.key === "ArrowDown" && suggestOpen.value && list.length) {
    e.preventDefault();
    activeIndex.value = (activeIndex.value + 1) % list.length;
  } else if (e.key === "ArrowUp" && suggestOpen.value && list.length) {
    e.preventDefault();
    activeIndex.value = activeIndex.value <= 0 ? list.length - 1 : activeIndex.value - 1;
  } else if (e.key === "Enter") {
    if (suggestOpen.value && activeIndex.value >= 0 && list[activeIndex.value]) {
      pick(list[activeIndex.value]);
    } else {
      submitSearch();
    }
  } else if (e.key === "Escape") {
    // Menu ouvert : Échap le ferme, et rien d'autre (sinon `useRaccourcis` quitte le champ).
    if (suggestOpen.value) e.preventDefault();
    closeSuggest();
  }
}
function clearSearch() {
  query.value = "";
  clearSuggestions();
  suggestOpen.value = false;
  runSearch();
}

// Fermeture au clic en dehors de la barre de recherche.
function onDocClick(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest(".store-search-wrap")) closeSuggest();
}
onMounted(() => document.addEventListener("click", onDocClick));
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocClick);
  clearTimeout(debounce);
});

// --- Grille (toutes les offres, résultats de recherche) ---

/** Un montant dans la devise de l'offre qui le porte. */
const price = (montant: number, it: StoreGridItem) => formatPrix(montant, it.currency);

/**
 * Ce qu'une carte sans offre montre à la place du prix : la sortie annoncée d'un jeu pas encore
 * sorti (mise en avant), sinon « Aucune offre ».
 */
const sansOffre = (it: StoreGridItem) =>
  it.sortie ? libelleSortie(it.sortie) || t("boutique.accueil.carte.pasDOffre") : t("boutique.aucuneOffre");

/** Jaquette ITAD si fournie et non cassée, sinon dégradé (géré côté template). */
const failed = ref(new Set<string>());
/** Jaquette du comparateur, sinon celles de la wishlist si le jeu y est (`useImagesWishlist`). */
const imagesWishlist = useImagesWishlist();
function coverSrc(it: StoreGridItem): string | null {
  for (const url of [it.coverUrl, ...imagesWishlist(it.gameId)]) {
    if (url && !failed.value.has(url)) return url;
  }
  return null;
}
function onCoverError(url: string | null) {
  if (url) failed.value = new Set(failed.value).add(url);
}
</script>

<template>
  <div class="store">
    <div class="store-head">
      <div class="store-title">
        <h1>{{ t("boutique.titre") }}</h1>
      </div>
      <div class="store-outils">
        <div class="store-search-wrap">
          <div class="store-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <input
              v-model="query"
              data-recherche
              type="text"
              :placeholder="t('boutique.rechercher')"
              :aria-label="t('boutique.rechercher')"
              autocomplete="off"
              enterkeyhint="search"
              role="combobox"
              aria-autocomplete="list"
              :aria-expanded="suggestOpen && suggestions.length > 0"
              @input="onInput"
              @keydown="onSearchKey"
              @focus="query && (suggestOpen = true)"
            />
            <button v-if="query" class="clear" :aria-label="t('boutique.effacer')" @click="clearSearch">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <button class="go" @click="submitSearch">{{ t("boutique.lancerRecherche") }}</button>
          </div>

          <ul v-if="suggestOpen && suggestions.length" class="suggest" role="listbox">
            <li
              v-for="(s, i) in suggestions"
              :key="s.gameId"
              class="suggest-item"
              :class="{ active: i === activeIndex }"
              role="option"
              :aria-selected="i === activeIndex"
              @mousedown.prevent="pick(s)"
              @mouseenter="activeIndex = i"
            >
              <span class="suggest-cover">
                <img v-if="s.coverUrl" :src="s.coverUrl" alt="" loading="lazy" />
              </span>
              <span class="suggest-title">{{ s.title }}</span>
              <svg class="suggest-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </li>
          </ul>
        </div>
        <MenuCategories
          class="store-cats"
          :options="optionsCategories"
          :libelle="libelleCategories"
          :actif="enCategories"
          :titre="cats.choisis.value.length > 1 ? cats.libelle.value : undefined"
          @basculer="(cle) => cats.basculer(Number(cle))"
          @effacer="cats.effacer()"
        />
        <!-- Dans l'application seulement : le site ne sait pas ouvrir l'appli Xbox. -->
        <button v-if="!MODE_WEB" class="chip store-wl" :aria-label="t('boutique.gamePass.titre')" @click="showGamePass()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9h4M8 7v4M15 9h.01M18 11h.01" /><path d="M7.5 5h9a4.5 4.5 0 0 1 4.4 5.4l-.9 4.6a2.5 2.5 0 0 1-4.3 1.2L13.5 14h-3l-2.2 2.2A2.5 2.5 0 0 1 4 15l-.9-4.6A4.5 4.5 0 0 1 7.5 5z" /></svg>
          <span class="wl-libelle">{{ t("boutique.gamePass.titre") }}</span>
        </button>
        <!-- La wishlist n'a plus son onglet : elle s'ouvre d'ici, et l'onglet Boutique reste allumé. -->
        <button class="chip store-wl" :aria-label="t('boutique.wishlist.titre')" @click="showWishlist()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20s-7-4.3-7-9.3A3.7 3.7 0 0 1 12 8a3.7 3.7 0 0 1 7 2.7c0 5-7 9.3-7 9.3Z" /></svg>
          <span class="wl-libelle">{{ t("boutique.wishlist.titre") }}</span>
        </button>
      </div>
    </div>

    <!-- Grille vide : son propre message le dit déjà. -->
    <PrixReleves :jeux="affiches" :attente="prixAttendus && affiches.length > 0" />

    <section v-if="enCategories" class="parcours" :aria-label="cats.libelle.value">
      <div class="bar">
        <div class="choisies">
          <button
            v-for="id in cats.choisis.value"
            :key="id"
            class="chip choisie"
            :title="t('boutique.categories.retirer', { nom: cats.noms.get(id) ?? '' })"
            :aria-label="t('boutique.categories.retirer', { nom: cats.noms.get(id) ?? '' })"
            @click="cats.basculer(id)"
          >
            {{ cats.noms.get(id) ?? `#${id}` }}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M7 7l10 10M17 7L7 17" /></svg>
          </button>
          <span v-if="cats.etat.value === 'pret'" class="n">{{ totalCategories }}</span>
        </div>
        <span class="spacer" />
        <MenuChoix
          class="a-droite"
          :options="optionsTrisCategories"
          :choisie="cats.tri.value"
          :libelle="t(`boutique.categories.tris.${cats.tri.value}`)"
          :nom-menu="t('bibliotheque.laterale.trier')"
          @choisir="(tri) => (cats.tri.value = tri)"
        >
          <template #icone>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" /></svg>
          </template>
        </MenuChoix>
      </div>

      <div v-if="cats.etat.value === 'chargement' && !cats.jeux.value.length" class="empty">
        <span class="spin" />
        <p>{{ t("boutique.chargement") }}</p>
      </div>
      <div v-else-if="cats.etat.value === 'echec'" class="empty">
        <p>{{ t("boutique.categories.echec") }}</p>
        <button class="chip" @click="cats.charger()">{{ t("boutique.accueil.reessayer") }}</button>
      </div>
      <div v-else-if="cats.etat.value === 'pret' && !cats.jeux.value.length" class="empty">
        <p>{{ t("boutique.categories.aucun") }}</p>
        <p class="dim">{{ t("boutique.categories.aucunAide") }}</p>
      </div>
      <div v-else class="grid" :class="{ dim: cats.etat.value === 'chargement' }">
        <StoreShelfCard v-for="j in cats.jeux.value" :key="j.appId" :jeu="j" />
      </div>

      <button
        v-if="cats.etat.value === 'pret' && cats.jeux.value.length < cats.total.value"
        class="plus"
        :disabled="cats.chargementSuite.value"
        @click="cats.chargerPlus()"
      >
        <span v-if="cats.chargementSuite.value" class="spin petit" />
        {{ t("boutique.accueil.toutes.chargerPlus") }}
      </button>
    </section>

    <div v-else class="accueil">
      <template v-if="!activeQuery">
        <StoreHero v-if="vedette.length" :jeux="vedette" />
        <div v-else-if="homeEtat === 'chargement' || homeEtat === 'vide'" class="vedette-fantome" aria-hidden="true">
          <span class="spin" />
        </div>
        <div v-else-if="homeEtat === 'echec'" class="panne">
          <p>{{ t("boutique.accueil.echec") }}</p>
          <button class="chip" @click="chargerAccueil(true)">{{ t("boutique.accueil.reessayer") }}</button>
        </div>

        <StoreRow
          v-if="promos.length"
          id="rayon-promos"
          :titre="t('boutique.accueil.promos.titre')"
          format="paysage"
          :nombre="promos.length"
        >
          <template #actions>
            <button class="lien" @click="allerA('rayon-toutes')">{{ t("boutique.accueil.toutVoir") }}</button>
          </template>
          <StoreDealCard v-for="d in promos" :key="d.gameId" :offre="d" />
        </StoreRow>

        <!-- Les promos de sa wishlist, juste sous celles du moment et sous la même forme. -->
        <StoreWishlistDeals />

        <div id="rayon-classements" class="duo">
          <StoreRanking :ventes="home?.topSellers ?? []" :etat-ventes="homeEtat" />
          <StoreGiveaways id="rayon-offerts" :offres="home?.giveaways ?? []" :chargement="homeEtat !== 'pret'" />
        </div>

        <StoreGenres id="rayon-genres" />

        <div id="rayon-gratuits" ref="gratuitsEl">
          <StoreRow
            :titre="t('boutique.accueil.gratuits.titre')"
            format="paysage"
            :nombre="gratuits.items.length"
          >
            <StoreShelfCard v-for="j in gratuits.items" :key="j.appId" :jeu="j" format="paysage" />
            <template v-if="!gratuits.items.length && gratuits.etat !== 'echec'">
              <div v-for="n in 4" :key="n" class="fantome-paysage" aria-hidden="true" />
            </template>
          </StoreRow>
          <div v-if="gratuits.etat === 'echec' && !gratuits.items.length" class="panne petite">
            {{ t("boutique.accueil.echec") }}
            <button class="chip" @click="chargerRayon('freeToPlay', undefined, true)">{{ t("boutique.accueil.reessayer") }}</button>
          </div>
        </div>
      </template>

      <section id="rayon-toutes" class="toutes">
        <div v-if="!activeQuery" class="rayon-tete">
          <div><h2>{{ t("boutique.accueil.toutes.titre") }}</h2></div>
        </div>
        <div class="bar">
          <span v-if="activeQuery || randomMode" class="ctx">
            {{ activeQuery ? t("boutique.resultatsPour", { requete: activeQuery }) : t("boutique.hasard") }}
            <span class="n">· {{ items.length }}</span>
          </span>
          <span class="spacer" />
          <button
            class="chip random"
            :disabled="randomLoading"
            :title="t('boutique.auHasardAide')"
            @click="pickRandom"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none" /><circle cx="16" cy="8" r="1.3" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" /><circle cx="8" cy="16" r="1.3" fill="currentColor" stroke="none" /><circle cx="16" cy="16" r="1.3" fill="currentColor" stroke="none" /></svg>
            {{ randomLoading ? t("boutique.pioche") : t("boutique.auHasard") }}
          </button>
          <MenuChoix
            v-if="!activeQuery"
            class="a-droite"
            :options="SORTS"
            :choisie="randomMode ? null : sort"
            :libelle="randomMode ? t('boutique.hasard') : libelleTri"
            :nom-menu="t('bibliotheque.laterale.trier')"
            @choisir="setSort"
          >
            <template #icone>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" /></svg>
            </template>
          </MenuChoix>
        </div>

        <div v-if="loading && !items.length" class="empty">
          <span class="spin" />
          <p>{{ t("boutique.chargement") }}</p>
        </div>
        <div v-else-if="indisponible && !items.length" class="empty">
          <p>{{ t("boutique.indisponible") }}</p>
          <p class="dim">{{ enAttente("grille") ? t("boutique.repriseAuto") : t("boutique.indisponibleAide") }}</p>
          <button class="chip" @click="retryGrid">{{ t("boutique.accueil.reessayer") }}</button>
        </div>
        <div v-else-if="!items.length" class="empty">
          <p>{{ t("boutique.aucun") }}</p>
          <p v-if="activeQuery" class="dim">{{ t("boutique.autreTitre") }}</p>
        </div>

        <div v-else class="grid" :class="{ dim: loading }">
          <button
            v-for="it in items"
            :key="it.gameId"
            class="card cover-card"
            @click="openProduct(it.gameId)"
          >
            <div class="cover" :style="{ background: gradientFor(it.gameId) }">
              <img
                v-if="coverSrc(it)"
                :key="coverSrc(it)!"
                class="cover-img"
                :src="coverSrc(it)!"
                alt=""
                loading="lazy"
                @error="onCoverError(coverSrc(it))"
              />
              <BandeauAbonnement :game-id="it.gameId" />
              <span v-if="it.savings > 0" class="badge">-{{ it.savings }}%</span>
              <span v-else-if="it.sortie" class="badge a-venir">{{ t("boutique.aVenir") }}</span>
              <span v-if="possession(it.title)" class="coin"><StorePossede :etat="possession(it.title)!" /></span>
              <span
                v-else
                class="wish-dot"
                :class="{ on: isWishlisted(it.gameId) }"
                role="button"
                :aria-label="isWishlisted(it.gameId) ? t('boutique.retirerWishlist') : t('boutique.ajouterWishlist')"
                :title="isWishlisted(it.gameId) ? t('boutique.retirerWishlist') : t('boutique.ajouterWishlist')"
                @click.stop="toggleWishlist({ gameId: it.gameId, title: it.title, coverUrl: it.coverUrl })"
              >
                <svg viewBox="0 0 24 24" :fill="isWishlisted(it.gameId) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2"><path d="M12 20s-7-4.3-7-9.3A3.7 3.7 0 0 1 12 8a3.7 3.7 0 0 1 7 2.7c0 5-7 9.3-7 9.3Z" /></svg>
              </span>
              <span class="cover-scrim" />
              <span class="cover-title">{{ it.title }}</span>
            </div>
            <div class="meta">
              <div v-if="it.price !== null" class="prix">
                <span class="now" :class="{ hot: it.savings > 0 }">{{ price(it.price, it) }}</span>
                <span v-if="it.savings > 0 && it.normalPrice !== null" class="was">{{ price(it.normalPrice, it) }}</span>
              </div>
              <span v-else class="sans-offre" :class="{ sortie: it.sortie }">{{ sansOffre(it) }}</span>
              <span v-if="it.storeName" class="store-name">{{ it.storeName }}</span>
            </div>
          </button>
        </div>

        <button v-if="hasMore && !randomMode && !activeQuery && items.length" class="plus" :disabled="loadingMore" @click="loadMore">
          <span v-if="loadingMore" class="spin petit" />
          {{ t("boutique.accueil.toutes.chargerPlus") }}
        </button>
      </section>
    </div>
    <SourcePrix class="source-prix" />
  </div>
</template>

<style scoped>
.source-prix { margin: 34px 0 8px; }
.store { min-width: 0; }
.store-head { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; margin-bottom: 18px; }
.store-title h1 { font-size: 26px; font-weight: 800; letter-spacing: -0.03em; margin: 0; }
/* Recherche par titre, catégories et wishlist : côte à côte, jamais l'une sous l'autre. Base de 420 px : sous
   cette place, l'ensemble passe sous le titre au lieu d'écraser le champ jusqu'à le rendre illisible. */
.store-outils { display: flex; gap: 8px; margin-left: auto; flex: 1 1 420px; min-width: 320px; max-width: 780px; }
.store-search-wrap { position: relative; flex: 1; min-width: 0; }
/* Les boutons des catégories et de la wishlist, à la hauteur de la barre de recherche. */
.store-cats { align-self: stretch; display: flex; flex: none; }
.store-cats :deep(.cat-btn) { height: 100%; padding: 0 14px; border-radius: 12px; }
.store-wl { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 0 14px; border-radius: 12px; }
.store-wl svg { width: 14px; height: 14px; flex: none; }

/* Résultats d'une recherche par catégories. */
.choisies { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.chip.choisie {
  display: inline-flex; align-items: center; gap: 6px; font-weight: 600;
  background: var(--accent-soft); color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.chip.choisie svg { width: 12px; height: 12px; opacity: 0.8; }
.choisies .n { font-family: var(--mono); font-size: 13px; color: var(--text-faint); font-variant-numeric: tabular-nums; }
.store-search {
  display: flex; align-items: center; gap: 8px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 4px 4px 4px 12px;
}
.store-search:focus-within { border-color: var(--accent); }
.store-search > svg { width: 17px; height: 17px; color: var(--text-faint); flex: none; }
.store-search input { flex: 1; min-width: 0; background: none; border: none; color: var(--text); font-size: 14px; padding: 8px 0; }
/* La bordure de la barre marque déjà le focus : un second contour ferait double emploi. */
.store-search input:focus-visible { outline: none; }
.store-search .clear { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; background: none; border: none; color: var(--text-faint); }
.store-search .clear svg { width: 15px; height: 15px; }
.store-search .clear:hover { background: var(--surface-2); color: var(--text); }
.store-search .go { flex: none; padding: 8px 14px; border-radius: 9px; background: var(--accent); color: var(--accent-ink); border: none; font-weight: 600; font-size: 13px; }
.store-search .go:hover { background: var(--accent-hover); }

/* Menu déroulant d'autocomplétion */
.suggest {
  position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 40;
  list-style: none; margin: 0; padding: 6px; max-height: 380px; overflow-y: auto;
  background: var(--surface); border: 1px solid var(--border); border-radius: 13px;
  box-shadow: var(--shadow-hero); display: flex; flex-direction: column; gap: 1px;
}
.suggest-item {
  display: flex; align-items: center; gap: 11px; padding: 7px 9px; border-radius: 9px; cursor: pointer;
}
.suggest-item.active { background: var(--surface-2); }
.suggest-cover {
  width: 34px; height: 45px; flex: none; border-radius: 6px; overflow: hidden;
  background: var(--surface-3); border: 1px solid var(--border);
}
.suggest-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.suggest-title {
  flex: 1; min-width: 0; font-size: 13.5px; font-weight: 600; color: var(--text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.suggest-go { width: 16px; height: 16px; color: var(--text-faint); flex: none; opacity: 0; }
.suggest-item.active .suggest-go { opacity: 1; }

/* Accueil : une colonne de rayons. `scroll-margin` : une ancre ne se cache pas sous la barre du haut. */
.accueil { display: flex; flex-direction: column; gap: 40px; }
.accueil > * { scroll-margin-top: 90px; }
.lien { background: none; border: none; padding: 0 6px; color: var(--accent); font-size: 13px; font-weight: 600; }
.lien:hover { text-decoration: underline; }
.duo { display: grid; grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr); gap: 28px; align-items: start; }
#rayon-offerts { scroll-margin-top: 90px; }
.vedette-fantome {
  /* Mêmes hauteurs que la vedette (StoreHero.vue) : rien ne saute quand elle arrive. */
  height: 460px; border-radius: 22px; border: 1px solid var(--border); background: var(--surface);
  display: grid; place-items: center;
}
.fantome-paysage { aspect-ratio: 460 / 215; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.panne { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 0; color: var(--text-faint); }
.panne p { margin: 0; }
.panne.petite { flex-direction: row; padding: 0; font-size: 13px; }

.bar { display: flex; align-items: center; gap: 8px; margin-bottom: 18px; flex-wrap: wrap; }
.bar .ctx { font-size: 14px; font-weight: 600; color: var(--text); }
.bar .ctx .n { font-family: var(--mono); color: var(--text-faint); font-weight: 400; }
.bar .spacer { flex: 1; }
/* Base `.chip` dans style.css. Bouton « Au hasard » : accentué et distinct des puces de tri. */
.chip.random {
  display: inline-flex; align-items: center; gap: 6px; font-weight: 600;
  color: var(--accent); border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.chip.random svg { width: 15px; height: 15px; }
.chip.random:hover { background: color-mix(in srgb, var(--accent) 20%, transparent); border-color: var(--accent); color: var(--accent); }
.chip.random:disabled { opacity: 0.6; cursor: default; }
.toutes .rayon-tete { margin-bottom: 8px; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: 22px 20px; transition: opacity 0.15s; }
.grid.dim { opacity: 0.5; }
/* Fond de carte partagé : `.cover-card` dans style.css ; cœur `.wish-dot` aussi. */
.coin { position: absolute; top: 9px; left: 9px; z-index: 3; }
.meta { display: flex; align-items: baseline; gap: 8px; padding: 0 2px; }
.meta .prix .now { font-size: 16px; }
.store-name { margin-left: auto; font-family: var(--mono); font-size: 10.5px; color: var(--text-faint); }
/* Résultat de recherche sans offre : la sortie annoncée, mise en avant, à la place du prix. */
.sans-offre { font-size: 12.5px; font-weight: 600; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sans-offre.sortie { font-size: 13.5px; font-weight: 700; color: var(--accent); }
.cover-card .badge.a-venir { font-family: inherit; color: var(--accent-ink); background: var(--accent); box-shadow: none; }
.plus {
  display: flex; align-items: center; gap: 8px; margin: 26px auto 0; padding: 10px 22px; border-radius: 11px;
  border: 1px solid var(--border); background: var(--surface); color: var(--text); font-weight: 600; font-size: 13.5px;
}
.plus:hover:not(:disabled) { border-color: var(--border-strong); }
.plus:disabled { opacity: 0.7; cursor: default; }

.empty { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 80px 0; text-align: center; color: var(--text-faint); font-size: 14px; }
.empty p { margin: 3px 0; }
.empty .dim { font-size: 12.5px; opacity: 0.8; }
.spin { width: 26px; height: 26px; border-radius: 50%; border: 3px solid var(--border-strong); border-top-color: var(--accent); animation: spin 0.7s linear infinite; margin-bottom: 14px; }
.spin.petit { width: 14px; height: 14px; border-width: 2px; margin: 0; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 980px) {
  .duo { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .vedette-fantome { height: 420px; }
}
@media (max-width: 620px) {
  .store-head { flex-direction: column; align-items: stretch; gap: 0; margin-bottom: 14px; }
  .store-outils { margin-left: 0; max-width: none; min-width: 0; flex: none; }
  /* La barre du bas dit déjà où l'on est : le titre reste pour les lecteurs d'écran. */
  .store-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  /* Le clavier du téléphone a sa touche de recherche. */
  .store-search { padding-right: 6px; }
  .store-search .go { display: none; }
  .store-cats :deep(.cat-libelle), .store-cats :deep(.caret) { display: none; }
  /* Comme les catégories : l'icône seule, sinon le bouton sort de l'écran. */
  .store-wl { padding: 0 12px; }
  .store-wl .wl-libelle { display: none; }
  .accueil { gap: 28px; }
  .accueil > *, #rayon-offerts { scroll-margin-top: 12px; }
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
  .meta { flex-wrap: wrap; gap: 2px 8px; }
  .store-name { margin-left: 0; }
}
</style>
