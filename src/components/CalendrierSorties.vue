<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { calendrier, type CaseJeu, type Colonne } from "../lib/calendrier";
import { useSortiesWishlist } from "../composables/useSortiesWishlist";
import { etiquetteIntl, t } from "../i18n";
import { gradientFor } from "../lib/covers";
import type { WishlistItem } from "../types";
import BandeauAbonnement from "./BandeauAbonnement.vue";

/**
 * Le calendrier des sorties de la wishlist : une frise horizontale, les jeux accrochés à leur
 * date, « Aujourd'hui » entre ce qui est sorti et ce qui est attendu. Le rangement est dans
 * `lib/calendrier.ts` ; ici, les libellés et la mise en page.
 */
const props = defineProps<{
  items: WishlistItem[];
  coverSrc: (it: WishlistItem) => string | null;
}>();
const emit = defineEmits<{ open: [it: WishlistItem]; imgError: [url: string | null] }>();

const { sorties, chargement, indisponible, charger } = useSortiesWishlist();

watch(
  () => props.items.map((it) => it.appId).join(),
  () => void charger(props.items.map((it) => it.appId)),
  { immediate: true },
);

const cal = computed(() => calendrier(props.items, (it) => (it.appId ? sorties.value.get(it.appId) : null), (it) => it.title));

/** Rien à montrer tant que la première réponse n'est pas là : tout serait « Date inconnue ». */
const aucuneDate = computed(() => props.items.every((it) => !it.appId || !sorties.value.has(it.appId)));
const attente = computed(() => chargement.value && aucuneDate.value);
const panne = computed(() => indisponible.value && aucuneDate.value);

function libelleColonne(col: Colonne<WishlistItem>): string {
  switch (col.genre) {
    case "mois":
      return new Intl.DateTimeFormat(etiquetteIntl.value, { month: "long", year: "numeric" }).format(new Date(col.annee, col.periode, 1));
    case "trimestre":
      return t("boutique.accueil.carte.trimestre", { n: col.periode, annee: col.annee });
    case "prochainement":
      return t("boutique.wishlist.calendrier.prochainement");
    case "inconnue":
      return t("boutique.wishlist.calendrier.inconnue");
    default:
      return String(col.annee);
  }
}

const jourMois = (d: Date) => new Intl.DateTimeFormat(etiquetteIntl.value, { day: "numeric", month: "short" }).format(d);

/** La date sous la jaquette, quand l'en-tête de colonne ne la dit pas déjà. */
function libelleJeu(c: CaseJeu<WishlistItem>, col: Colonne<WishlistItem>): string {
  const s = c.sortie;
  if (!s) return "";
  const d = s.releaseDate ? new Date(s.releaseDate * 1000) : null;
  if (!s.comingSoon || s.releaseDisplay === "date_full") return d ? jourMois(d) : "";
  if (s.releaseDisplay === "date_month") return t("boutique.wishlist.calendrier.jourAPreciser");
  // Le texte libre de l'éditeur, s'il dit autre chose que l'en-tête (« Prochainement »).
  const texte = s.releaseText?.trim() ?? "";
  return texte && texte.toLowerCase() !== libelleColonne(col).toLowerCase() ? texte : "";
}

const aujourdhui = jourMois(new Date());

// Au premier affichage des dates, la frise s'ouvre sur « Aujourd'hui » plutôt que sur 2015.
const piste = ref<HTMLElement | null>(null);
const marque = ref<HTMLElement | null>(null);
/** Ref par fonction : dans un `v-for`, `ref="marque"` donnerait un tableau. */
function poserMarque(el: unknown) {
  if (el instanceof HTMLElement) marque.value = el;
}
let centree = false;
watch(
  () => cal.value.colonnes.length && !aucuneDate.value,
  async (pret) => {
    if (!pret || centree) return;
    await nextTick();
    if (!piste.value || !marque.value) return;
    centree = true;
    piste.value.scrollLeft = Math.max(0, marque.value.offsetLeft - piste.value.clientWidth * 0.3);
  },
  { immediate: true },
);
</script>

<template>
  <div v-if="attente" class="etat">
    <span class="spin big" />
    <p>{{ t("boutique.wishlist.calendrier.recuperation") }}</p>
  </div>

  <div v-else-if="panne" class="etat">
    <p>{{ t("boutique.wishlist.calendrier.indisponible") }}</p>
    <button class="chip" @click="charger(items.map((it) => it.appId))">{{ t("boutique.wishlist.calendrier.reessayer") }}</button>
  </div>

  <div v-else class="cal">
    <p class="bilan">
      <span class="a-venir">{{ t("boutique.wishlist.calendrier.aVenir", { n: cal.aVenir }) }}</span>
      <span>·</span>
      <span>{{ t("boutique.wishlist.calendrier.sortis", { n: cal.sortis }) }}</span>
      <span v-if="chargement" class="spin" />
    </p>

    <div ref="piste" class="piste">
      <template v-for="(col, i) in cal.colonnes" :key="col.cle">
        <div v-if="i === cal.aujourdhui" :ref="poserMarque" class="aujourdhui">
          <span class="lib">{{ t("boutique.wishlist.calendrier.aujourdhui") }}</span>
          <span class="date">{{ aujourdhui }}</span>
        </div>
        <section
          class="col"
          :class="[col.genre, { passe: col.passe }]"
          :aria-label="libelleColonne(col)"
          :title="col.genre === 'inconnue' ? t('boutique.wishlist.calendrier.inconnueAide') : undefined"
        >
          <header>
            <span class="lib">{{ libelleColonne(col) }}</span>
            <span class="nb">{{ col.jeux.length }}</span>
          </header>
          <div class="axe"><span class="point" /></div>
          <div class="jeux">
            <button
              v-for="c in col.jeux"
              :key="c.jeu.gameId || c.jeu.appId"
              class="card cover-card"
              :title="c.jeu.title"
              @click="emit('open', c.jeu)"
            >
              <div class="cover" :style="{ background: gradientFor(c.jeu.gameId || String(c.jeu.appId)) }">
                <img
                  v-if="coverSrc(c.jeu)"
                  :key="coverSrc(c.jeu)!"
                  class="cover-img"
                  :src="coverSrc(c.jeu)!"
                  alt=""
                  loading="lazy"
                  @error="emit('imgError', coverSrc(c.jeu))"
                />
                <BandeauAbonnement :game-id="c.jeu.gameId" />
                <span v-if="c.jeu.savings > 0" class="badge">-{{ c.jeu.savings }}%</span>
                <span class="cover-scrim" />
                <span class="cover-title">{{ c.jeu.title || t("boutique.wishlist.jeuSteam") }}</span>
              </div>
              <span v-if="libelleJeu(c, col)" class="quand">{{ libelleJeu(c, col) }}</span>
            </button>
          </div>
        </section>
      </template>
      <div v-if="cal.aujourdhui === cal.colonnes.length" :ref="poserMarque" class="aujourdhui">
        <span class="lib">{{ t("boutique.wishlist.calendrier.aujourdhui") }}</span>
        <span class="date">{{ aujourdhui }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.etat { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 70px 0; color: var(--text-faint); font-size: 14px; text-align: center; }
.etat p { margin: 0; }
.spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--border-strong); border-top-color: var(--accent); animation: spin 0.7s linear infinite; display: inline-block; }
.spin.big { width: 26px; height: 26px; border-width: 3px; margin-bottom: 4px; }
@keyframes spin { to { transform: rotate(360deg); } }

.bilan { display: flex; align-items: center; gap: 8px; margin: -6px 0 14px; font-family: var(--mono); font-size: 12.5px; color: var(--text-faint); }
.bilan .a-venir { color: var(--accent); }

/* La frise : des colonnes collées (pas de `gap`) pour que l'axe soit un seul trait. */
.piste {
  display: flex; align-items: stretch; overflow-x: auto; padding: 4px 0 18px;
  /* Les bords s'estompent : la frise continue de part et d'autre, elle n'est pas coupée. */
  mask-image: linear-gradient(90deg, transparent, #000 24px, #000 calc(100% - 24px), transparent);
}
.piste > :first-child { margin-left: 16px; }
.piste > :last-child { margin-right: 16px; }

.col { flex: 0 0 auto; width: 150px; padding: 0 9px; display: flex; flex-direction: column; }
.col header { display: flex; align-items: baseline; gap: 6px; min-height: 20px; padding: 0 2px; }
.col .lib { font-size: 13px; font-weight: 700; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.col .lib::first-letter { text-transform: uppercase; }
.col .nb { font-family: var(--mono); font-size: 11px; color: var(--text-faint); }
.col.passe .lib { color: var(--text-dim); font-weight: 600; }

/* L'axe traverse toute la colonne, padding compris : d'une colonne à l'autre, il ne se coupe pas. */
.axe { position: relative; height: 22px; margin: 0 -9px 10px; }
.axe::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 2px solid var(--border-strong); }
.point {
  position: absolute; left: 13px; top: 50%; width: 10px; height: 10px; margin-top: -5px; border-radius: 50%;
  background: var(--accent); box-shadow: 0 0 0 3px var(--bg);
}
.col.passe .point { background: var(--bg); border: 2px solid var(--text-faint); }
/* Ce qu'on ne sait pas dater : un axe en pointillés, plus de point. */
.col:is(.prochainement, .inconnue) .axe::before { border-top-style: dashed; }
.col:is(.prochainement, .inconnue) .point { background: var(--bg); border: 2px dashed var(--text-faint); }
.col.inconnue { opacity: 0.75; }

.jeux { display: flex; flex-direction: column; gap: 16px; }
.jeux .cover-card { gap: 6px; }
.jeux .cover-card .cover-title { left: 10px; right: 10px; bottom: 10px; font-size: 14px; }
.jeux .cover-card .badge { top: 8px; right: 8px; font-size: 11px; padding: 2px 6px; }
.quand { font-family: var(--mono); font-size: 11.5px; color: var(--text-dim); padding: 0 2px; }
.col.passe .cover { filter: saturate(0.75); }

/* « Aujourd'hui » : un trait vertical à l'accent, sur toute la hauteur de la frise. */
.aujourdhui {
  flex: 0 0 auto; position: relative; width: 74px; display: flex; flex-direction: column; align-items: center;
  font-size: 12px; font-weight: 700; color: var(--accent);
}
.aujourdhui::before { content: ""; position: absolute; left: 0; right: 0; top: 31px; border-top: 2px solid var(--border-strong); }
.aujourdhui::after { content: ""; position: absolute; top: 42px; bottom: 0; left: 50%; width: 2px; margin-left: -1px; background: linear-gradient(var(--accent), transparent); }
.aujourdhui .lib { white-space: nowrap; line-height: 20px; }
/* Téléphone : des colonnes plus étroites, pour en voir deux et demie plutôt que deux. */
@media (max-width: 620px) {
  .col { width: 124px; padding: 0 7px; }
  .axe { margin: 0 -7px 10px; }
  .point { left: 11px; }
  .aujourdhui { width: 66px; }
}
.aujourdhui .date { position: relative; z-index: 1; margin-top: 2px; padding: 1px 7px; border-radius: 99px; font-family: var(--mono); font-size: 11px; font-weight: 600; color: var(--accent-ink); background: var(--accent); }
</style>
