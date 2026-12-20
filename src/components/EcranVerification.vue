<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import { ouvrirVisite } from "../lib/web";
import CaptchaTurnstile from "./CaptchaTurnstile.vue";

/**
 * L'entrée de la version web sans compte : le contrôle anti-robot, avant que la Boutique ne demande
 * quoi que ce soit. La plupart du temps Cloudflare tranche seul en une seconde ; il n'affiche sa case
 * à cocher que s'il a un doute.
 */
const emit = defineEmits<{ (e: "admis"): void }>();

const captchaEl = ref<InstanceType<typeof CaptchaTurnstile> | null>(null);
const erreur = ref("");

async function presenter(jeton: string | null) {
  if (!jeton) return;
  erreur.value = "";
  try {
    await ouvrirVisite(jeton);
    emit("admis");
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : t("web.captcha.refuse");
  }
}

/** Au clic seulement : un jeton ne sert qu'une fois, et réessayer tout seul tournerait en boucle. */
function reessayer() {
  erreur.value = "";
  captchaEl.value?.reinitialiser();
}
</script>

<template>
  <main class="ecran">
    <div class="marque">
      <svg viewBox="0 0 24 24" fill="#1a0f0c" aria-hidden="true">
        <path d="M6.6 7.3 L8.7 7.3 L9.1 19.6 L6.2 19.6 Z" />
        <path d="M15.3 7.3 L17.4 7.3 L17.8 19.6 L14.9 19.6 Z" />
        <rect x="11.2" y="8.9" width="1.6" height="2.6" />
        <rect x="4.5" y="11.1" width="15" height="2.1" rx="0.4" />
        <path d="M2.5 5 Q12 7.5 21.5 5 L21.5 7.4 Q12 9.9 2.5 7.4 Z" />
        <path d="M2.5 5 L1.3 4 L0.9 5.7 L2.5 7.4 Z" />
        <path d="M21.5 5 L22.7 4 L23.1 5.7 L21.5 7.4 Z" />
      </svg>
    </div>
    <h1>{{ t("web.visite.titre") }}</h1>
    <p class="aide">{{ t("web.visite.aide") }}</p>
    <div class="controle">
      <CaptchaTurnstile ref="captchaEl" action="visite" discret @jeton="presenter" />
    </div>
    <p v-if="erreur" class="erreur" role="alert">
      {{ erreur }}
      <button type="button" class="lien" @click="reessayer">{{ t("web.captcha.reessayer") }}</button>
    </p>
  </main>
</template>

<style scoped>
.ecran { min-height: 100vh; box-sizing: border-box; padding: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.marque {
  width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center;
  background: linear-gradient(140deg, var(--accent), #ff9a6b); box-shadow: 0 10px 28px -8px var(--accent);
}
.marque svg { width: 32px; height: 32px; }
h1 { margin: 20px 0 6px; font-size: 18px; }
.aide { margin: 0; font-size: 13px; color: var(--text-dim); }
.controle { width: 100%; max-width: 320px; margin-top: 18px; }
.erreur { margin: 0; max-width: 320px; font-size: 13px; line-height: 1.5; color: var(--text-dim); }
.lien { padding: 0; border: none; background: none; color: var(--accent); font: inherit; cursor: pointer; text-decoration: underline; }
</style>
