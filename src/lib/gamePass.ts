import type { JeuCatalogue } from "../types";

/** Les tris de la page Game Pass. */
export type TriGamePass = "az" | "ajouts";

/** Sans accents, marques ni ponctuation : « Pokémon™ » et « pokemon » se trouvent l'un l'autre. */
function reduire(texte: string): string {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Microsoft a parfois deux produits pour un même jeu : le premier suffit. */
export function sansDoublons(jeux: JeuCatalogue[]): JeuCatalogue[] {
  const vus = new Set<string>();
  return jeux.filter((j) => {
    const cle = reduire(j.titre) || j.id;
    return !vus.has(cle) && !!vus.add(cle);
  });
}

/** Les jeux d'une sélection, dans son ordre ; ceux dont la fiche n'est pas arrivée manquent. */
export function selection(ids: string[], jeux: ReadonlyMap<string, JeuCatalogue>): JeuCatalogue[] {
  return sansDoublons(ids.map((id) => jeux.get(id)).filter((j): j is JeuCatalogue => !!j));
}

/** Tout le catalogue, de A à Z ou les ajouts récents d'abord (dans l'ordre de Microsoft). */
export function ranger(jeux: JeuCatalogue[], tri: TriGamePass, ajouts: string[], langue: string): JeuCatalogue[] {
  const ordre = new Intl.Collator(langue, { numeric: true, sensitivity: "base", ignorePunctuation: true });
  const rang = new Map(tri === "ajouts" ? ajouts.map((id, i) => [id, i]) : []);
  const place = (j: JeuCatalogue) => rang.get(j.id) ?? rang.size;
  return sansDoublons([...jeux].sort((a, b) => place(a) - place(b) || ordre.compare(a.titre, b.titre)));
}

/** Les jeux dont le titre ou le studio contient la recherche. */
export function chercher(jeux: JeuCatalogue[], requete: string): JeuCatalogue[] {
  const q = reduire(requete);
  if (!q) return requete.trim() ? [] : jeux;
  return jeux.filter((j) => reduire(j.titre).includes(q) || reduire(j.studio ?? "").includes(q));
}
