<script setup lang="ts">
import { ouvrirPage } from "../composables/usePageWeb";
import { t } from "../i18n";

/**
 * D'où viennent les prix. ⚠️ À garder partout où ils s'affichent : les conditions de l'API
 * d'IsThereAnyDeal demandent d'être cité.
 *
 * `enTete` : la même mention, en titre d'un bloc de prix (la comparaison d'une fiche de la
 * Boutique), à la place d'une ligne de plus sous le bloc.
 */
defineProps<{ enTete?: boolean }>();
const SITE = "https://isthereanydeal.com/";
</script>

<template>
  <p class="source" :class="{ 'en-tete': enTete }">
    {{ t("boutique.source") }}
    <button type="button" @click="ouvrirPage(SITE)">IsThereAnyDeal</button>
  </p>
</template>

<style scoped>
.source { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--text-faint); text-align: center; }
.source button {
  padding: 0; border: none; background: none; font: inherit; color: var(--text-dim); cursor: pointer;
  text-decoration: underline; text-underline-offset: 2px;
}
.source button:hover { color: var(--text); }
/* Mêmes proportions que les autres titres de la colonne des prix (`.compare-label`). */
.source.en-tete {
  padding: 4px 0 10px; text-align: left;
  font-size: 11px; line-height: 1.4; text-transform: uppercase; letter-spacing: 0.1em; font-weight: 700;
}
</style>
