/**
 * Les formules du Game Pass (Essential, Premium, Ultimate, PC) qui comprennent un jeu, pour
 * l'encart de la fiche. Le comparateur dit seulement « Game Pass » : la formule vient de
 * Microsoft, qui publie une liste de produits par formule, et du Microsoft Store pour savoir
 * quels produits sont ce jeu-là.
 *
 * Même calcul que `metadata/gamepass.rs` côté application : les deux doivent rester d'accord,
 * en particulier sur `titreNormalise`, dont les cas de test sont communs.
 *
 * ⚠️ Ni l'une ni l'autre adresse n'est une API documentée : ce sont celles qu'utilise la page
 * du catalogue sur xbox.com (`xgpcatPopulate-2025.js`, objet `guidAmpt`). Si elles changent,
 * la fiche retombe simplement sur « Inclus dans le Game Pass », sans formule.
 */

import { DELAI_MS, chaine, lireJson, memo, tableau } from "./lib.js";

/** Les listes de produits de chaque formule, du palier le plus bas au plus haut, puis le PC. */
export const LISTES = {
  essential: "34031711-5a70-4196-bab7-45757dc2294e",
  premium: "09a72c0d-c466-426a-9580-b78955d8173a",
  ultimate: "97c6c862-d28a-4907-a3d5-c401f2296a53",
  pc: "609d944c-d395-4c0a-9ea4-e9f39b52c1ad",
};

export const MAX_TITRE_GAMEPASS = 120;
const UN_JOUR = 86_400;

/**
 * Un titre réduit à ce qui désigne le jeu : sans accents ni marques déposées, sans l'édition
 * (« Édition standard », « : Voidheart Edition ») ni la plateforme (« for Windows »,
 * « (Game Preview) »). Hades et Hades II restent distincts ; la version console et la version
 * PC d'un même jeu, deux produits chez Microsoft, se rejoignent.
 */
export function titreNormalise(titre) {
  // 1. Minuscules, sans accents ni marques déposées.
  const plie = (titre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[™®©]/g, "")
    // Ce que la décomposition ne sépare pas : même table que `plier` côté application.
    .replace(/[æœß]/g, (c) => ({ æ: "ae", œ: "oe", ß: "ss" })[c])
    .replace(/ø/g, "o");
  // 2. Les parenthèses de plateforme : « (Game Preview) », « (PC) », « (Windows) », « (Xbox One) ».
  const sansPlateforme = plie.replace(/\(([^()]*)\)/g, (tout, dedans) => (estPlateforme(dedans.trim()) ? " " : tout));
  // 3. Par segments (« : », « - » entouré d'espaces) : l'édition et tout ce qui la suit tombent.
  //    Une édition connue ne prend pas avec elle le nom qui la précède (« New Vegas Ultimate Edition »).
  const reste = [];
  for (const [i, segment] of sansPlateforme.split(/:|\s[-–—]\s/).entries()) {
    const m = mots(segment);
    if (i === 0 || !edition(m)) {
      reste.push(...m);
      continue;
    }
    const court = sansFin(m);
    if (!edition(court)) reste.push(...court);
    break;
  }
  // 4. Les fins d'édition sans séparateur (« Standard Edition », « Édition standard »).
  return sansFin(reste).join(" ");
}

const edition = (m) => m.includes("edition") || m.includes("editions");
const mots = (texte) => texte.split(/[^a-z0-9]+/).filter(Boolean);
const estPlateforme = (texte) => ["game preview", "pc", "windows"].includes(texte) || texte.startsWith("xbox");

const EDITION_AVANT = new Set(["standard", "deluxe", "gold", "ultimate", "complete", "definitive", "anniversary", "premium", "special", "goty"]);
const EDITION_APRES = new Set(["standard", "deluxe", "gold", "anniversaire", "ultime", "complete", "definitive"]);

function sansFin(m) {
  const n = m.length;
  const finit = (...suite) => n > suite.length && suite.every((s, i) => m[n - suite.length + i] === s);
  if (finit("for", "windows", "launcher")) return sansFin(m.slice(0, -3));
  if (finit("for", "windows", "10")) return sansFin(m.slice(0, -3));
  if (finit("for", "windows")) return sansFin(m.slice(0, -2));
  if (finit("game", "of", "the", "year", "edition")) return m.slice(0, -5);
  if (n > 2 && m[n - 1] === "edition" && EDITION_AVANT.has(m[n - 2])) return m.slice(0, -2);
  if (n > 2 && m[n - 2] === "edition" && EDITION_APRES.has(m[n - 1])) return m.slice(0, -2);
  return m;
}

/**
 * Les formules qui comprennent ce jeu, d'après les produits trouvés au Microsoft Store :
 * seuls comptent ceux qui portent le même titre et figurent dans une liste. Vide si aucun.
 */
export function formulesDe(titre, produits, listes) {
  const voulu = titreNormalise(titre);
  if (!voulu) return [];
  const ids = produits.filter((p) => titreNormalise(p.titre) === voulu).map((p) => p.id);
  return Object.keys(LISTES).filter((formule) => ids.some((id) => listes[formule]?.has(id)));
}

async function lire(url) {
  try {
    const reponse = await fetch(url, { signal: AbortSignal.timeout(DELAI_MS) });
    return reponse.ok ? lireJson(await reponse.text()) : null;
  } catch {
    return null;
  }
}

/** Les ids de produits d'une liste ; `null` si Microsoft n'a pas répondu. */
async function liste(ctx, sigl) {
  const r = await lire(`https://catalog.gamepass.com/sigls/v2?id=${sigl}&language=en-us&market=${ctx.region}`);
  return r === null ? null : tableau(r).map((e) => chaine(e?.id)).filter(Boolean);
}

/** Les quatre listes de la région, gardées un jour : elles bougent quelques fois par mois. */
async function listes(ctx) {
  const texte = await memo(ctx, `gamepass/listes/${ctx.region}`, UN_JOUR, async () => {
    const lues = await Promise.all(Object.values(LISTES).map((sigl) => liste(ctx, sigl)));
    return lues.includes(null) ? null : JSON.stringify(Object.fromEntries(Object.keys(LISTES).map((f, i) => [f, lues[i]])));
  });
  const lu = texte === null ? null : lireJson(texte);
  return lu === null ? null : Object.fromEntries(Object.keys(LISTES).map((f) => [f, new Set(tableau(lu[f]))]));
}

/** Les produits que le Microsoft Store propose pour ce titre (une dizaine au plus). */
async function recherche(ctx, titre) {
  const url =
    `https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=${ctx.region}` +
    `&languages=en-us&productFamilyNames=Games&query=${encodeURIComponent(titre)}`;
  const r = await lire(url);
  if (r === null) return null;
  return tableau(r.Results)
    .flatMap((famille) => tableau(famille?.Products))
    .map((p) => ({ id: chaine(p?.ProductId), titre: chaine(p?.Title) }))
    .filter((p) => p.id && p.titre);
}

/** `{ formules: [...] }` pour ce titre ; `null` si Microsoft n'a pas répondu. */
export async function formulesGamePass(ctx, titre) {
  const [lues, produits] = await Promise.all([listes(ctx), recherche(ctx, titre)]);
  if (lues === null || produits === null) return null;
  return { formules: formulesDe(titre, produits, lues) };
}
