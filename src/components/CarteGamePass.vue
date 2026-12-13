<script setup lang="ts">
import type { Possession } from "../composables/usePossession";
import { gradientFor } from "../lib/covers";
import { useImageCascade } from "../lib/images";
import { t } from "../i18n";
import type { JeuCatalogue } from "../types";
import StorePossede from "./StorePossede.vue";

/**
 * Un jeu du catalogue Game Pass : sa jaquette ouvre la fiche de la Boutique, le bouton
 * l'installe dans l'appli Xbox, ou le lance s'il est déjà là.
 */
const props = defineProps<{ jeu: JeuCatalogue; etat: Possession; installe: boolean }>();
defineEmits<{ ouvrir: []; agir: [] }>();

const { src, onError } = useImageCascade(() => [props.jeu.jaquette]);
</script>

<template>
  <div class="carte-gp">
    <button class="cover-card" :title="t('boutique.gamePass.voirPrix', { titre: jeu.titre })" @click="$emit('ouvrir')">
      <span class="cover" :style="{ background: gradientFor(jeu.id) }">
        <img v-if="src" :key="src" class="cover-img" :src="src" alt="" loading="lazy" @error="onError" />
        <span v-if="etat" class="coin"><StorePossede :etat="etat" /></span>
        <span class="cover-scrim" />
        <span class="cover-title">{{ jeu.titre }}</span>
      </span>
    </button>
    <p class="studio" :title="jeu.studio ?? undefined">{{ jeu.studio }}</p>
    <button
      class="agir"
      :class="{ jouer: installe }"
      :title="installe ? undefined : t('boutique.abonnements.installerAide')"
      :aria-label="installe ? t('boutique.gamePass.jouerA', { titre: jeu.titre }) : t('boutique.gamePass.installerJeu', { titre: jeu.titre })"
      @click="$emit('agir')"
    >
      <svg v-if="installe" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
      <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
      {{ installe ? t("bibliotheque.jouer") : t("bibliotheque.installer") }}
    </button>
  </div>
</template>

<style scoped>
.carte-gp { display: flex; flex-direction: column; min-width: 0; }
.cover { display: block; }
.coin { position: absolute; top: 9px; left: 9px; z-index: 3; }
.studio {
  margin: 9px 2px 8px; min-height: 16px; font-size: 12px; line-height: 16px; color: var(--text-faint);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.agir {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; width: 100%; padding: 8px;
  border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer;
  color: var(--text); background: rgba(16, 124, 16, 0.2); border: 1px solid rgba(63, 191, 63, 0.35);
}
.agir:hover, .agir.jouer { color: #fff; background: var(--game-pass); border-color: var(--game-pass); }
.agir.jouer:hover { filter: brightness(1.12); }
.agir svg { width: 15px; height: 15px; flex: none; }
</style>
