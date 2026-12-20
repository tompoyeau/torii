/**
 * L'adresse d'un jeu dans la version web : `/jeu/<identifiant>/<titre>`.
 *
 * L'identifiant est l'appid Steam s'il y en a un (court, et lisible par les autres outils), sinon
 * celui du comparateur. Le titre est là pour qui lit le lien, et sert de repli si l'appid ne
 * mène nulle part.
 */

/** La version web en ligne. C'est elle qu'on partage, même depuis l'application. */
const SITE = "https://app.torii-app.fr";

const MAX_TITRE = 60;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface JeuAdresse {
  gameId: string;
  appId?: number | null;
  title?: string | null;
}

/** « Pokémon™ : Épée & Bouclier » → `pokemon-epee-bouclier`. Vide pour un titre sans lettre latine. */
export function titreLisible(titre: string): string {
  return titre
    .replace(/[™®©]/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_TITRE)
    .replace(/^-+|-+$/g, "");
}

export function cheminJeu({ gameId, appId, title }: JeuAdresse): string {
  const titre = titreLisible(title ?? "");
  return `/jeu/${appId || encodeURIComponent(gameId)}${titre ? `/${titre}` : ""}`;
}

export const lienJeu = (jeu: JeuAdresse) => SITE + cheminJeu(jeu);

/** Le jeu que désigne une adresse de la version web ; `null` si elle n'en désigne aucun. */
export function lireChemin(chemin: string): { gameId: string } | { appId: number; titre: string } | null {
  const m = /^\/jeu\/([^/]+)(?:\/([a-z0-9-]*))?\/?$/i.exec(chemin);
  if (!m) return null;
  if (/^[1-9]\d{0,9}$/.test(m[1])) return { appId: Number(m[1]), titre: (m[2] ?? "").replace(/-+/g, " ").trim() };
  return UUID.test(m[1]) ? { gameId: m[1].toLowerCase() } : null;
}
