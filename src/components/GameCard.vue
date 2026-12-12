<script setup lang="ts">
import { computed } from "vue";
import type { Game } from "../types";
import { platformName } from "../data/platforms";
import { useLibrary } from "../composables/useLibrary";
import { useGamePassXbox } from "../composables/useGamePassXbox";
import { useContextMenu } from "../composables/useContextMenu";
import PlatformIcon from "./PlatformIcon.vue";
import { t } from "../i18n";
import { useImageCascade } from "../lib/images";
import { MODE_WEB } from "../lib/mode";

const props = withDefaults(
  defineProps<{
    game: Game;
    /**
     * Actions personnelles sur la carte (favori, masquer, menu contextuel).
     *
     * 🔑 À couper dans la bibliothèque **d'un ami** : ces gestes touchent TA bibliothèque,
     * et les proposer sur les jeux de quelqu'un d'autre laisse croire qu'on agit sur les
     * siens. Pour les jeux qu'on possède aussi, ils marcheraient — mais rien à l'écran ne
     * dit lesquels, ce qui est pire qu'un bouton absent.
     */
    actions?: boolean;
  }>(),
  { actions: true },
);
defineEmits<{ (e: "open"): void }>();

const { setHidden, setFavorite } = useLibrary();
const { openContext } = useContextMenu();

/**
 * Image de la carte, en cascade : jaquette portrait du launcher (`coverUrl`) → celle
 * d'IGDB (`coverAlt`) → à défaut visuel paysage (`heroUrl`, recadré) → à défaut rien (le
 * dégradé reprend la main). Certains jeux Steam n'ont pas de jaquette 600x900 mais ont
 * un hero → on l'utilise plutôt qu'un dégradé.
 */
const { src: coverSrc, onError: onCoverError } = useImageCascade(() => [
  props.game.coverUrl,
  props.game.coverAlt,
  props.game.heroUrl,
  props.game.heroAlt,
]);

/** Nombre de copies du jeu dans le groupe familial Steam (≥2 = plusieurs copies). */
const familyCopies = computed(() => props.game.familyOwners?.length ?? 0);

const { auGamePass } = useGamePassXbox();
/** Jeu Xbox : dit acheté ; sinon au Game Pass aujourd'hui (bandeau), ou seulement déjà joué. */
const gamePass = computed(() => auGamePass(props.game));
const provenance = computed(() => {
  const g = props.game;
  if (g.sources && g.sources.length > 1) return g.sources.map((s) => platformName(s.platform)).join(" · ");
  if (g.xboxPurchased) return t("bibliotheque.xbox.achete");
  if (gamePass.value === false && g.lastPlayedAt) return t("bibliotheque.xbox.dejaJoue");
  return platformName(g.platform);
});

/** Bascule le jeu dans/hors la liste d'exclusion (sans ouvrir le détail). */
function toggleHidden() {
  setHidden(props.game.id, !props.game.hidden);
}

/** Épingle/retire le jeu des favoris (sans ouvrir le détail). */
function toggleFavorite() {
  setFavorite(props.game.id, !props.game.favorite);
}
</script>

<template>
  <button
    class="card cover-card"
    @click="$emit('open')"
    @contextmenu="actions && openContext($event, game)"
  >
    <!-- Sur le web, le serveur ne sait pas ce qui est installé où : rien n'est grisé, et il n'y a
         rien à lancer depuis la carte. -->
    <div class="cover" :class="{ uninstalled: !game.installed && !MODE_WEB }" :style="{ background: game.cover }">
      <img
        v-if="coverSrc"
        :key="coverSrc"
        class="cover-img"
        :src="coverSrc"
        alt=""
        loading="lazy"
        decoding="async"
        @error="onCoverError"
      />
      <span v-if="gamePass" class="bandeau-abo" :title="t('bibliotheque.xbox.auGamePassAide')">Game Pass</span>
      <span class="cover-plat"><PlatformIcon :platform="game.platform" /></span>
      <!-- 🔑 MASQUER À GAUCHE, FAVORIS À DROITE — et l'ordre du DOM est l'ordre à l'écran.
           L'étoile est le seul des deux boutons qui reste affiché hors survol (`.fav.on`
           garde `opacity: 1`) ; le bouton masquer, lui, est invisible mais occupe quand
           même sa place. En dernière position, l'étoile épinglée se cale donc dans le
           coin de la jaquette, au lieu d'en être écartée par un bouton qu'on ne voit
           pas. -->
      <div v-if="actions" class="cover-actions">
        <button
          class="cover-act"
          :title="game.hidden ? t('bibliotheque.carte.reafficher') : t('bibliotheque.carte.masquer')"
          :aria-label="game.hidden ? t('bibliotheque.carte.reafficher') : t('bibliotheque.carte.masquer')"
          @click.stop="toggleHidden"
        >
          <svg v-if="game.hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.8 2.8" /><path d="M9.4 5.2A9.3 9.3 0 0 1 12 5c5 0 9 4.5 9 7a12 12 0 0 1-2.2 3M6.1 6.2A12.7 12.7 0 0 0 3 12c0 2.5 4 7 9 7a9.4 9.4 0 0 0 3.6-.7" /></svg>
        </button>
        <button
          class="cover-act fav"
          :class="{ on: game.favorite }"
          :title="game.favorite ? t('bibliotheque.carte.retirerFavoris') : t('bibliotheque.carte.ajouterFavoris')"
          :aria-label="game.favorite ? t('bibliotheque.carte.retirerFavoris') : t('bibliotheque.carte.ajouterFavoris')"
          :aria-pressed="game.favorite"
          @click.stop="toggleFavorite"
        >
          <svg viewBox="0 0 24 24" :fill="game.favorite ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2"><path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.7.9 5.1L12 16.9l-4.6 2.4.9-5.1L4.5 10l5.2-.8z" /></svg>
        </button>
      </div>
      <span class="cover-scrim" />
      <span v-if="familyCopies >= 2" class="cover-fam" :title="t('bibliotheque.carte.copiesFamille', { n: familyCopies })">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 6a3 3 0 0 1 0 5.6M17.5 19a5.5 5.5 0 0 0-2.5-4.3" /></svg>
        {{ familyCopies }}
      </span>
      <span class="cover-title">{{ game.title }}</span>
      <span v-if="!MODE_WEB" class="cover-hover">
        <span class="cover-play">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
        </span>
      </span>
    </div>
    <div class="card-meta">
      <span class="card-name">{{ game.title }}</span>
      <span class="card-sub">
        <span>{{ provenance }}</span>
        <template v-if="game.hoursPlayed != null"><span>·</span><span>{{ t("bibliotheque.heures", { n: game.hoursPlayed }) }}</span></template>
        <template v-if="!MODE_WEB">
          <span>·</span>
          <span :class="game.installed ? 'installed' : 'not-installed'">
            {{ game.installed ? t("bibliotheque.installe") : t("bibliotheque.nonInstalle") }}
          </span>
        </template>
      </span>
    </div>
  </button>
</template>

<style scoped>
/* Le fond de carte (rayon, ombre, survol, jaquette, voile, titre) vient de
   `.cover-card` dans style.css — partagé avec la Boutique et la Wishlist. Ici,
   uniquement ce qui est propre à la bibliothèque. */
/* 🔑 PAS DE VOILE RAYÉ SUR LES JAQUETTES, ET C'EST DÉFINITIF.
   Un `.cover::before` posait ici une trame diagonale blanche, censée donner du grain.
   Elle a d'abord été rendue trop visible par une optimisation qui lui a retiré son mode
   de fusion, puis ramenée à son opacité d'origine — mais la vraie réponse était ailleurs :
   personne n'en voulait. Une texture décorative sur l'illustration d'un jeu se remarque
   toujours à la longue, et une jaquette est déjà une image finie ; on ne la retouche pas.
   ⚠️ Ne pas la réintroduire « en plus discret » : c'est le chemin qu'on vient de parcourir
   deux fois. Bonus, une règle et une couche de composition en moins par carte. */
.cover-plat {
  position: absolute; top: 11px; left: 11px; z-index: 2; width: 26px; height: 26px;
  border-radius: 8px; display: grid; place-items: center;
  background: rgba(12, 10, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.16);
}
.cover-plat :deep(.platform-icon) { width: 15px; height: 15px; }
.cover-actions {
  position: absolute; top: 9px; right: 9px; z-index: 4; display: flex; gap: 6px;
}
/* ⚠️ LE FLOU N'EST POSE QU'AU SURVOL, et c'est le gros de l'economie. Ces boutons sont
   en `opacity: 0` tant qu'on ne survole pas la carte — mais un `backdrop-filter` coute
   meme invisible : il cree une couche que le compositeur doit preparer a chaque image.
   Avec quatre elements floutes par carte, une grille de 26 jaquettes en portait plus de
   cent. Deplacer la regle dans l'etat `:hover` n'en laisse qu'une poignee, sur la seule
   carte regardee — a rendu strictement identique, puisqu'on ne voyait pas les autres. */
.cover-act {
  width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; cursor: pointer;
  background: rgba(12, 10, 18, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.16); color: #fff;
  opacity: 0; transform: scale(0.9); transition: opacity 0.18s, transform 0.18s, background 0.15s, color 0.15s;
}
.cover-act svg { width: 15px; height: 15px; }
.card:hover .cover-act { backdrop-filter: blur(6px); }
.cover-act:hover { background: rgba(40, 30, 55, 0.85); border-color: rgba(255, 255, 255, 0.35); }
.card:hover .cover-act { opacity: 1; transform: scale(1); }
/* Une étoile épinglée reste visible même hors survol, en couleur d'accent. */
.cover-act.fav.on { opacity: 1; transform: scale(1); color: var(--accent); border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
.cover-act.fav.on:hover { background: color-mix(in srgb, var(--accent) 22%, rgba(12, 10, 18, 0.72)); }
.cover-hover {
  position: absolute; inset: 0; z-index: 3; display: grid; place-items: center;
  background: rgba(12, 8, 20, 0.42); opacity: 0; transition: opacity 0.2s;
}
.card:hover .cover-hover { backdrop-filter: blur(2px); }
.cover-play {
  width: 54px; height: 54px; border-radius: 50%; background: var(--accent); color: var(--accent-ink);
  display: grid; place-items: center; transform: scale(0.8); transition: transform 0.2s;
  box-shadow: 0 10px 24px -8px rgba(0, 0, 0, 0.6);
}
.cover-play svg { width: 22px; height: 22px; margin-left: 2px; }
.card:hover .cover-hover { opacity: 1; }
.card:hover .cover-play { transform: scale(1); }
.card-meta { display: flex; flex-direction: column; gap: 3px; padding: 0 2px; }
.card-name { font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; }
/* 🔑 Chaque morceau reste entier (`nowrap`) et c'est la ligne qui passe à la ligne : sinon une
   carte étroite tassait chacun dans sa propre colonne (« Epic / Games », « 6 / h »,
   « Non / installé »), dès que la plateforme avait un nom en deux mots. */
.card-sub {
  font-family: var(--mono); font-size: 11px; color: var(--text-faint);
  display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; font-variant-numeric: tabular-nums;
}
.card-sub > span { white-space: nowrap; }
.card-sub .installed { color: var(--manual); }
.card-sub .not-installed { color: var(--text-faint); }
.cover.uninstalled { filter: saturate(0.85) brightness(0.9); }
.card:hover .cover.uninstalled { filter: none; }
/* Badge « copies famille » (bas-droite de la cover) */
.cover-fam {
  position: absolute; right: 10px; bottom: 12px; z-index: 2; display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 7px 2px 6px; border-radius: 99px; font-family: var(--mono); font-size: 11px; font-weight: 700; color: #fff;
  background: rgba(12, 10, 18, 0.78); border: 1px solid rgba(255, 255, 255, 0.18);
}
.cover-fam svg { width: 13px; height: 13px; }
</style>
