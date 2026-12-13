import { computed } from "vue";
import { t } from "../i18n";
import { installSource } from "../lib/tauri";
import type { Game } from "../types";
import { useLibrary } from "./useLibrary";
import { normaliserTitre } from "./usePossession";

/**
 * Installer un jeu du Game Pass, ou y jouer s'il l'est déjà : ce que partagent l'encart de la
 * fiche produit et la page « Game Pass ».
 */
export function useInstallationXbox() {
  const { games } = useLibrary();

  /** Les jeux installés par l'appli Xbox, prêts à lancer sur cette copie. */
  const installes = computed(() => {
    const parId = new Map<string, Game>();
    const parTitre = new Map<string, Game>();
    for (const g of games.value) {
      const copies = g.sources?.length ? g.sources : [{ ...g, id: g.id }];
      for (const c of copies) {
        if (c.platform !== "xbox" || !c.installed) continue;
        const jeu: Game = { ...g, platform: c.platform, launchTarget: c.launchTarget, installed: true };
        parId.set(c.id ?? g.id, jeu);
        const cle = normaliserTitre(g.title);
        if (cle) parTitre.set(cle, jeu);
      }
    }
    return { parId, parTitre };
  });

  /** Le jeu installé par Xbox : par son paquet si on le connaît, sinon par l'un de ses titres. */
  function installe(titres: (string | null | undefined)[], paquet?: string | null): Game | null {
    const { parId, parTitre } = installes.value;
    const exact = paquet ? parId.get(`xbox:${paquet}`) : undefined;
    if (exact) return exact;
    for (const titre of titres) {
      const trouve = titre ? parTitre.get(normaliserTitre(titre)) : undefined;
      if (trouve) return trouve;
    }
    return null;
  }

  /** Ouvre la page du produit dans l'appli Xbox, et rend ce qu'il faut en dire. */
  async function installer(produit: string): Promise<string> {
    try {
      await installSource("xbox", produit);
      return t("boutique.abonnements.xboxOuvert");
    } catch {
      return t("boutique.abonnements.xboxAbsent");
    }
  }

  return { installe, installer };
}
