<script setup lang="ts">
import { computed, watch } from "vue";
import { abonnementsDe, demanderAbonnements, estGamePass } from "../composables/useAbonnements";
import { t } from "../i18n";

/**
 * Le bandeau « Game Pass » en haut d'une jaquette de la Boutique. À poser en enfant direct de
 * `.cover` ou `.visuel` : les pastilles du haut (remise, note, cœur…) descendent alors sous lui
 * (`style.css`, « Bandeau d'abonnement »).
 */
const props = defineProps<{ gameId: string | null | undefined }>();

watch(() => props.gameId, (id) => demanderAbonnements(id), { immediate: true });

const gamePass = computed(() => abonnementsDe(props.gameId).some(estGamePass));
</script>

<template>
  <span v-if="gamePass" class="bandeau-abo" :title="t('boutique.abonnements.inclusGamePass')">Game Pass</span>
</template>
