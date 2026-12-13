<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  NOMS_FORMULES, abonnementsDe, demanderAbonnements, demanderFormules, estGamePass, formulesDe, produitPcDe,
} from "../composables/useAbonnements";
import { useLibrary } from "../composables/useLibrary";
import { useInstallationXbox } from "../composables/useInstallationXbox";
import { MODE_WEB } from "../lib/mode";
import { etiquetteIntl, t } from "../i18n";

/**
 * L'encart « Inclus dans le Game Pass » de la fiche produit, sous les boutons d'achat : les
 * abonnements où se trouve le jeu, la date où il en sort si elle est annoncée, et pour le Game
 * Pass les formules qui le comprennent (Essential, Premium, Ultimate, PC).
 *
 * Un jeu du PC Game Pass s'installe d'ici : sa page s'ouvre dans l'appli Xbox. 🔑 Le bouton est
 * là pour tout le monde, Torii ne sachant pas qui est abonné : c'est l'appli Xbox qui le dit.
 */
const props = defineProps<{ gameId: string | null | undefined; titre?: string | null }>();

watch(() => props.gameId, (id) => demanderAbonnements(id), { immediate: true });

const abonnements = computed(() => abonnementsDe(props.gameId));
/** Le Game Pass d'abord : c'est lui que le bandeau des cartes annonce. */
const principal = computed(() => abonnements.value.find(estGamePass) ?? abonnements.value[0] ?? null);
const gamePass = computed(() => !!principal.value && estGamePass(principal.value));

// La formule ne se demande qu'une fois le comparateur d'accord : jamais pour un jeu hors Game Pass.
watch(
  () => [props.gameId, props.titre, gamePass.value] as const,
  ([id, titre, gp]) => {
    if (gp) void demanderFormules(id, titre);
  },
  { immediate: true },
);
const formules = computed(() => (gamePass.value ? formulesDe(props.gameId) : []));

const titre = computed(() =>
  gamePass.value ? t("boutique.abonnements.inclusGamePass") : t("boutique.abonnements.inclusDans", { nom: principal.value?.name ?? "" }),
);

const details = computed(() => {
  const morceaux: string[] = [];
  const fin = principal.value?.leaving ? new Date(principal.value.leaving) : null;
  if (fin && !Number.isNaN(fin.getTime()) && fin.getTime() > Date.now()) {
    const date = new Intl.DateTimeFormat(etiquetteIntl.value, { day: "numeric", month: "short" }).format(fin);
    morceaux.push(t("boutique.abonnements.quitteLe", { date }));
  }
  const autres = abonnements.value.filter((a) => a !== principal.value).map((a) => a.name);
  if (autres.length) {
    morceaux.push(t("boutique.abonnements.aussiDans", { noms: autres.join(", ") }));
  }
  return morceaux.join(" · ");
});

const { launchOrInstall } = useLibrary();
const { installe: trouverInstalle, installer } = useInstallationXbox();

/** Le jeu, s'il est déjà installé par l'appli Xbox : on y joue au lieu de l'installer. */
const installe = computed(() => trouverInstalle([props.titre]));
const produitPc = computed(() => (!MODE_WEB && gamePass.value ? produitPcDe(props.gameId) : null));

/** Ce qu'a donné le dernier clic sur « Installer ». */
const message = ref<string | null>(null);
watch(() => props.gameId, () => (message.value = null));

async function actionGamePass() {
  if (installe.value) {
    launchOrInstall(installe.value);
    return;
  }
  if (produitPc.value) message.value = await installer(produitPc.value);
}
</script>

<template>
  <div v-if="principal" class="encart" :class="{ gp: gamePass }">
    <span class="pastille" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
        <path d="M6 9h4M8 7v4M15 9h.01M18 11h.01" />
        <path d="M7.5 5h9a4.5 4.5 0 0 1 4.4 5.4l-.9 4.6a2.5 2.5 0 0 1-4.3 1.2L13.5 14h-3l-2.2 2.2A2.5 2.5 0 0 1 4 15l-.9-4.6A4.5 4.5 0 0 1 7.5 5z" />
      </svg>
    </span>
    <span class="texte">
      <strong>{{ titre }}</strong>
      <span v-if="formules.length" class="formules" :title="t('boutique.abonnements.formulesAide')">
        <span class="formules-libelle">{{ t("boutique.abonnements.formules") }}</span>
        <span v-for="f in formules" :key="f" class="formule">{{ NOMS_FORMULES[f] }}</span>
      </span>
      <span v-if="details" class="details">{{ details }}</span>
    </span>
    <div v-if="produitPc" class="action">
      <button class="installer" :title="installe ? undefined : t('boutique.abonnements.installerAide')" @click="actionGamePass">
        <svg v-if="installe" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
        {{ installe ? t("bibliotheque.jouer") : t("boutique.abonnements.installer") }}
      </button>
      <p v-if="message && !installe" class="details" role="status">{{ message }}</p>
    </div>
  </div>
</template>

<style scoped>
.encart {
  margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 11px;
  font-size: 13px; color: var(--text); background: var(--surface-2); border: 1px solid var(--border);
}
.encart.gp { background: rgba(16, 124, 16, 0.14); border-color: rgba(63, 191, 63, 0.35); }
.pastille { flex: none; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: var(--text-faint); }
.encart.gp .pastille { background: var(--game-pass); }
.pastille svg { width: 15px; height: 15px; }
.texte { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.action { flex: 0 0 100%; }
.action .details { margin: 8px 0 2px; line-height: 1.45; }
.installer {
  width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 10px;
  border-radius: 10px; font-size: 13.5px; font-weight: 700; cursor: pointer; color: #fff; background: var(--game-pass); border: none;
}
.installer:hover { filter: brightness(1.12); }
.installer svg { width: 16px; height: 16px; }
.texte strong { font-weight: 700; }
.details { font-size: 12px; color: var(--text-dim); }
.formules { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 2px 0 1px; }
.formules-libelle { font-size: 12px; color: var(--text-dim); margin-right: 2px; }
.formule {
  font-size: 11px; font-weight: 700; line-height: 18px; padding: 0 7px; border-radius: 999px;
  color: var(--text); background: rgba(16, 124, 16, 0.22); border: 1px solid rgba(63, 191, 63, 0.35);
}
</style>
