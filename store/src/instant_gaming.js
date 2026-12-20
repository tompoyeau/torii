/**
 * L'adresse d'un jeu sur Instant Gaming, pour le bouton « Voir sur Instant Gaming » de la fiche.
 *
 * ⚠️ ACCORD AVEC ISTHEREANYDEAL (20/12/2026) : ITAD est la SEULE source de prix. Ce module ne lit
 * donc QUE l'adresse de la fiche : aucun prix, aucune remise, ni lus ni renvoyés. Ne jamais y
 * rajouter de prix, même « juste pour trier ».
 *
 * Instant Gaming n'a pas d'API publique. L'adresse `?ajax=true` de sa recherche renvoie un fragment
 * HTML qu'on lit au mieux. ⚠️ Fragile par nature : si le site change, on ne trouve plus la fiche et
 * le bouton retombe sur la recherche. Un seul appel par jeu, à la demande d'une fiche ouverte.
 * Mêmes règles que `metadata/instant_gaming.rs` dans l'application installée.
 */

const RECHERCHE_FR = "https://www.instant-gaming.com/fr/rechercher/";
const RECHERCHE_EN = "https://www.instant-gaming.com/en/search/";
const NAVIGATEUR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const DELAI_MS = 12_000;

/** Clé de rapprochement d'un titre (minuscules alphanumériques). */
export const cle = (titre) => [...titre].filter((c) => /[\p{Alphabetic}\p{N}]/u.test(c)).join("").toLowerCase();

/** Encodage de la recherche : le `+` pour l'espace, comme le formulaire du site. */
const encoder = (s) =>
  encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, "+");

/** Le premier attribut `nom="…"` du bloc. */
function attr(bloc, nom) {
  const motif = `${nom}="`;
  const i = bloc.indexOf(motif);
  if (i < 0) return null;
  const debut = i + motif.length;
  const fin = bloc.indexOf('"', debut);
  return fin < 0 ? null : bloc.slice(debut, fin);
}

/** Décode le minimum d'entités rencontrées dans les titres. */
const decode = (s) =>
  s
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&#039;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .trim();

/**
 * Rang d'une plateforme, du plus voulu au moins voulu ; `null` si ce n'est pas une édition PC.
 * Torii est un launcher PC, et Steam le cas le plus courant : « PC (Steam) » d'abord, puis les
 * autres éditions purement PC (GOG, EA…), et en dernier les clés mixtes console et PC (« Xbox
 * Series X|S / PC (Microsoft Store) »), sorties avant les autres pour Hades II.
 */
export function rangPlateforme(plateforme) {
  if (!plateforme) return 1;
  if (!plateforme.includes("pc")) return null;
  if (plateforme.startsWith("pc")) return plateforme.includes("steam") ? 0 : 1;
  return 2;
}

/**
 * L'adresse de l'édition PC d'un fragment de recherche, pour un titre normalisé `voulu`, ou `null`.
 * Le titre doit correspondre exactement : ça écarte les DLC et les éditions (« Elden Ring Shadow
 * of the Erdtree », « … Deluxe ») et les consoles. Entre plusieurs éditions PC, `rangPlateforme`.
 */
export function lireLien(html, voulu) {
  let retenu = null;
  for (const bloc of html.split("<article").slice(1)) {
    const apresTitre = bloc.split('class="title"')[1];
    const brut = apresTitre === undefined ? null : attr(apresTitre, "title");
    if (brut === null) continue;
    const titre = decode(brut);

    const lien = attr(bloc, "href");
    if (!lien?.startsWith("https://www.instant-gaming.com/")) continue;

    // Les titres sont suffixés « <Nom> - <Plateforme> (<Boutique>) ». On isole le nom (avant le
    // dernier « - ») et on ne garde que les éditions PC.
    const tiret = titre.lastIndexOf(" - ");
    const nom = tiret < 0 ? titre : titre.slice(0, tiret).trim();
    const rang = rangPlateforme(tiret < 0 ? "" : titre.slice(tiret + 3).toLowerCase());
    if (rang === null || cle(nom) !== voulu) continue;
    if (retenu === null || rang < retenu.rang) retenu = { rang, lien };
  }
  return retenu?.lien ?? null;
}

/** Une recherche : l'adresse trouvée, `null` si rien ne correspond. Lève si le site ne répond pas. */
async function cherche(base, titre, voulu) {
  const reponse = await fetch(`${base}?q=${encoder(titre)}&ajax=true`, {
    headers: { "User-Agent": NAVIGATEUR, "X-Requested-With": "XMLHttpRequest" },
    signal: AbortSignal.timeout(DELAI_MS),
  });
  if (!reponse.ok) throw new Error(`Instant Gaming : ${reponse.status}`);
  return lireLien(await reponse.text(), voulu);
}

/**
 * Sur le site de la langue. En français, repli sur le site anglais quand le site a traduit le titre
 * (« Shadow of the Erdtree » y devient « L'ombre de l'Arbre-monde »).
 */
async function trouver(titre, francais) {
  const voulu = cle(titre);
  if ([...voulu].length < 3) return null;
  if (!francais) return cherche(RECHERCHE_EN, titre, voulu);
  return (await cherche(RECHERCHE_FR, titre, voulu)) ?? cherche(RECHERCHE_EN, titre, voulu);
}

/**
 * L'adresse de la fiche d'un jeu sur Instant Gaming : `{ lien }`, `lien` à `null` si le jeu n'y est
 * pas trouvé. `null` si le site n'a pas répondu (rien à mémoriser, le bouton cherchera).
 *
 * 🔑 DEUX NOMS PLUTÔT QU'UN : le comparateur ne nomme pas toujours le jeu comme le site (« Dying
 * Light: The Beast Restored Land » d'un côté, « Dying Light: The Beast » de l'autre). Faute de
 * résultat, on réessaie avec `nomSteam()`, le nom du jeu sur Steam, demandé seulement à ce moment-là.
 */
export async function lienInstantGaming(ctx, titre, nomSteam) {
  const francais = ctx.langue === "fr";
  try {
    let lien = await trouver(titre, francais);
    if (lien === null) {
      const nom = await nomSteam();
      if (nom && cle(nom) !== cle(titre)) lien = await trouver(nom, francais);
    }
    // Le slug anglais placé sous `/fr/` est redirigé par le site vers son équivalent français.
    if (lien !== null && francais) lien = lien.replace("instant-gaming.com/en/", "instant-gaming.com/fr/");
    return { lien };
  } catch {
    return null;
  }
}
