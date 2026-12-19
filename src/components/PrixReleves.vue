<script setup lang="ts">
import { computed } from "vue";
import { etiquetteIntl, t } from "../i18n";
import { estAujourdhui, plusAncienReleve, type AvecReleve } from "../lib/reprise";

/**
 * « Derniers prix connus, relevés à 21:10 » : le comparateur est saturé ou en panne, et les
 * prix affichés ne sont pas du moment. Rien ne s'affiche le reste du temps.
 */
const props = defineProps<{
  jeux: readonly AvecReleve[];
  /** Un rechargement est prévu : sans prix de secours, on dit au moins que des prix manquent. */
  attente?: boolean;
}>();

const releve = computed(() => plusAncienReleve(props.jeux));
const texte = computed(() => {
  if (releve.value === null) return props.attente ? t("boutique.releve.manquants") : "";
  const heure = new Intl.DateTimeFormat(etiquetteIntl.value, { hour: "numeric", minute: "2-digit" })
    .format(new Date(releve.value * 1000));
  return t(estAujourdhui(releve.value) ? "boutique.releve.aujourdhui" : "boutique.releve.hier", { heure });
});
</script>

<template>
  <p v-if="texte" class="releves" role="status">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
    <span>{{ texte }}</span>
  </p>
</template>

<style scoped>
.releves {
  display: flex; align-items: flex-start; gap: 8px; margin: 0 0 16px; padding: 9px 13px; border-radius: 11px;
  background: var(--surface); border: 1px solid var(--border); color: var(--text-dim); font-size: 13px; line-height: 1.4;
}
.releves svg { width: 15px; height: 15px; flex: none; margin-top: 1.5px; color: var(--text-faint); }
</style>
