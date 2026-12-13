<script setup lang="ts">
import { computed, onActivated, ref } from "vue";
import { useCatalogueGamePass } from "../composables/useCatalogueGamePass";
import { useInstallationXbox } from "../composables/useInstallationXbox";
import { useLibrary } from "../composables/useLibrary";
import { usePossession, type Possession } from "../composables/usePossession";
import { usePreferences } from "../composables/usePreferences";
import { useStore } from "../composables/useStore";
import { showToast } from "../composables/useToast";
import { useUi } from "../composables/useUi";
import { etiquetteIntl, langueCourante, t } from "../i18n";
import { chercher, ranger, selection, type TriGamePass } from "../lib/gamePass";
import { gamepassTitresAnglais } from "../lib/tauri";
import type { Game, JeuCatalogue } from "../types";
import CarteGamePass from "./CarteGamePass.vue";
import ChampRecherche from "./ChampRecherche.vue";
import MenuChoix from "./MenuChoix.vue";
import StoreRow from "./StoreRow.vue";

/**
 * Le catalogue du PC Game Pass : ce qui arrive, ce qui part, ce qui se joue, puis tout.
 *
 * 🔑 Une vitrine, pas la bibliothèque du joueur : Torii ne sait pas s'il est abonné, et
 * « Installer » est là pour tout le monde. C'est l'appli Xbox qui tranche.
 */
const { etat, jeux, selections, total, remplissage, incomplet, ouvrir, reessayer } = useCatalogueGamePass();
const { showStore } = useUi();
const { openForTitles } = useStore();
const { possession } = usePossession();
const { installe, installer } = useInstallationXbox();
const { launchOrInstall } = useLibrary();
const { prefs } = usePreferences();

// La page reste en mémoire (`KeepAlive`) : `onActivated` vaut aussi pour la première ouverture.
onActivated(ouvrir);

interface Carte {
  jeu: JeuCatalogue;
  etat: Possession;
  copie: Game | null;
}

function carte(jeu: JeuCatalogue): Carte {
  return {
    jeu,
    etat: possession(jeu.titre) ?? possession(jeu.titreCourt),
    copie: installe([jeu.titre, jeu.titreCourt], jeu.paquet),
  };
}
/** Un jeu prêté par la famille n'est pas à soi : il reste. */
const gardee = (c: Carte) => !prefs.gamePassMasquerMiens || c.etat !== "possede";

const requete = ref("");
const enRecherche = computed(() => !!requete.value.trim());
const tri = ref<TriGamePass>("az");
const TRIS: TriGamePass[] = ["az", "ajouts"];
const optionsTri = computed(() => TRIS.map((cle) => ({ cle, nom: t(`boutique.gamePass.tris.${cle}`) })));

const rayons = computed(() =>
  (["ajouts", "departs", "populaires"] as const)
    .map((cle) => ({
      cle,
      titre: t(`boutique.gamePass.${cle}`),
      cartes: selection(selections.value[cle], jeux.value).map(carte).filter(gardee),
    }))
    .filter((r) => r.cartes.length),
);

const ranges = computed(() => ranger([...jeux.value.values()], tri.value, selections.value.ajouts, etiquetteIntl.value));
const grille = computed(() => chercher(ranges.value, requete.value).map(carte).filter(gardee));

async function ouvrirFiche(jeu: JeuCatalogue) {
  const ici = [jeu.titre, jeu.titreCourt];
  // Le comparateur ne connaît que les titres anglais.
  const titres = async () => (langueCourante.value === "en" ? ici : ((await gamepassTitresAnglais(jeu.id)) ?? ici));
  const resultat = await openForTitles(titres);
  if (resultat === "recherche") showStore();
  else if (resultat === "inconnu") showToast(t("boutique.gamePass.sansPrix", { titre: jeu.titre }), 4000);
}

async function agir(c: Carte) {
  if (c.copie) launchOrInstall(c.copie);
  else showToast(await installer(c.jeu.id), 6000);
}
</script>

<template>
  <div class="gp">
    <div class="tete">
      <button class="chip retour" :title="t('boutique.wishlist.retour')" @click="showStore()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 6l-6 6 6 6" /></svg>
        {{ t("boutique.titre") }}
      </button>
      <h1>{{ t("boutique.gamePass.titre") }}</h1>
      <span v-if="remplissage" class="avancee" role="status">
        <span class="spin" />{{ t("boutique.gamePass.avancee", { n: jeux.size, total }) }}
      </span>
      <span class="espace" />
      <template v-if="jeux.size">
        <ChampRecherche v-model="requete" :placeholder="t('boutique.wishlist.rechercher')" :libelle="t('boutique.gamePass.rechercherAide')" />
        <button
          class="chip masquer"
          :class="{ active: prefs.gamePassMasquerMiens }"
          :aria-pressed="prefs.gamePassMasquerMiens"
          @click="prefs.gamePassMasquerMiens = !prefs.gamePassMasquerMiens"
        >
          {{ t("boutique.gamePass.masquerMiens") }}
        </button>
      </template>
    </div>
    <p class="sous">{{ t("boutique.gamePass.explication") }}</p>

    <div v-if="etat === 'echec'" class="vide">
      <p>{{ t("boutique.gamePass.echec") }}</p>
      <p class="pale">{{ t("boutique.indisponibleAide") }}</p>
      <button class="chip" @click="reessayer">{{ t("boutique.accueil.reessayer") }}</button>
    </div>

    <div v-else-if="!jeux.size" class="vide" role="status">
      <span class="spin grand" />
      <p>{{ t("boutique.gamePass.chargement") }}</p>
    </div>

    <template v-else>
      <div v-if="incomplet" class="incomplet" role="status">
        {{ t("boutique.gamePass.incomplet") }}
        <button class="lien" @click="reessayer">{{ t("boutique.accueil.reessayer") }}</button>
      </div>

      <template v-if="!enRecherche">
        <StoreRow v-for="r in rayons" :key="r.cle" class="rayon" :titre="r.titre" :nombre="r.cartes.length">
          <CarteGamePass
            v-for="c in r.cartes"
            :key="c.jeu.id"
            :jeu="c.jeu"
            :etat="c.etat"
            :installe="!!c.copie"
            @ouvrir="ouvrirFiche(c.jeu)"
            @agir="agir(c)"
          />
        </StoreRow>
      </template>

      <section>
        <div class="rayon-tete">
          <h2>{{ enRecherche ? t("boutique.resultatsPour", { requete: requete.trim() }) : t("boutique.gamePass.tous") }}</h2>
          <span class="n">{{ t("bibliotheque.jeux", { n: grille.length }) }}</span>
          <div class="actions">
            <MenuChoix
              class="tri"
              :options="optionsTri"
              :choisie="tri"
              :libelle="t(`boutique.gamePass.tris.${tri}`)"
              :nom-menu="t('bibliotheque.laterale.trier')"
              @choisir="(cle) => (tri = cle)"
            />
          </div>
        </div>
        <p v-if="!grille.length" class="vide">{{ t("boutique.aucun") }}</p>
        <div v-else class="grille">
          <CarteGamePass
            v-for="c in grille"
            :key="c.jeu.id"
            :jeu="c.jeu"
            :etat="c.etat"
            :installe="!!c.copie"
            @ouvrir="ouvrirFiche(c.jeu)"
            @agir="agir(c)"
          />
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.gp { min-width: 0; }
.tete { display: flex; align-items: center; gap: 10px; }
.tete h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; white-space: nowrap; }
.espace { flex: 1; }
.retour { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.retour svg { width: 16px; height: 16px; }
.masquer { flex: none; }
.sous { margin: 8px 0 24px; font-size: 13px; color: var(--text-faint); }
.avancee { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-faint); white-space: nowrap; }
.rayon { margin-bottom: 34px; }
.rayon-tete { align-items: center; }
.n { font-family: var(--mono); font-size: 13px; color: var(--text-faint); white-space: nowrap; }
/* Le menu est au bord droit : il s'ouvre vers la gauche. */
.tri :deep(.menu) { left: auto; right: 0; }
.grille { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: 26px 20px; }

.incomplet { margin: -10px 0 22px; font-size: 13px; color: var(--text-dim); }
.lien { padding: 0; margin-left: 6px; background: none; border: none; font-size: 13px; font-weight: 600; color: var(--accent); cursor: pointer; }
.lien:hover { text-decoration: underline; }
.vide { display: flex; flex-direction: column; align-items: center; padding: 70px 0; text-align: center; color: var(--text-faint); font-size: 14px; }
.vide p { margin: 3px 0; }
.vide .pale { font-size: 12.5px; opacity: 0.8; }
.vide .chip { margin-top: 14px; }
.spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--border-strong); border-top-color: var(--accent); animation: spin 0.7s linear infinite; }
.spin.grand { width: 26px; height: 26px; border-width: 3px; margin-bottom: 14px; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 760px) {
  .tete { flex-wrap: wrap; row-gap: 12px; }
  .espace { flex-basis: 100%; height: 0; }
  .tete :deep(.recherche) { flex: 1 1 auto; width: auto; min-width: 0; }
}
@media (max-width: 620px) {
  .grille { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px 12px; }
}
</style>
