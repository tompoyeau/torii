/**
 * Les listes du comparateur : vitrine, jeux offerts, recherche, autocomplétion.
 * Mêmes règles que `metadata/store.rs` dans l'application installée.
 */

import { cheapest, devise, estRecord, finOffre, getJson, prixGroupes, releve } from "./itad.js";
import { chaine, entier, num, tableau, urlencode } from "./lib.js";
import { sorties } from "./steam.js";

const PAGE = 48;
const MAX_RESULTATS = 24;
/**
 * Au plus autant de jeux sans offre datés par recherche (les plus pertinents) : chacun coûte un
 * `games/info`, compté dans le plafond partagé `RL_ITAD` (10 appels / 10 s pour tout le service).
 */
const MAX_DATES = 3;
const MAX_SUGGESTIONS = 8;
const MAX_OFFERTS = 8;

/** Traduit un critère de tri de la vitrine en `sort` ITAD. */
export function triItad(tri) {
  switch (tri) {
    case "savings":
      return "-cut";
    case "price":
      return "price";
    case "recent":
      return "-time";
    case "rating":
      return "-rating";
    default:
      return "-trending";
  }
}

/** Une carte de grille depuis un objet deal (`/deals/v2` `list[]`), `null` s'il est inexploitable. */
export function itemDepuisDeal(it) {
  // Le prix et la boutique sont sous `deal` ; les visuels au niveau du jeu.
  const offre = it?.deal ?? it;
  const prix = num(offre?.price?.amount);
  const gameId = chaine(it?.id);
  const title = chaine(it?.title);
  if (prix === null || gameId === null || title === null) return null;
  return {
    gameId,
    title,
    coverUrl: chaine(it.assets?.boxart),
    price: prix,
    normalPrice: num(offre.regular?.amount) ?? prix,
    currency: devise(offre.price),
    savings: Math.round(num(offre.cut) ?? 0),
    storeName: chaine(offre.shop?.name) ?? "",
    buyUrl: chaine(offre.url) ?? "",
    bannerUrl: chaine(it.assets?.banner600),
    record: estRecord(offre),
    expiry: finOffre(offre),
    releve: releve(it),
  };
}

/** Remplace l'offre d'une carte. `false` si l'offre n'a pas de prix lisible. */
export function appliquerOffre(item, offre) {
  const prix = num(offre?.price?.amount);
  if (prix === null) return false;
  item.price = prix;
  item.normalPrice = num(offre.regular?.amount) ?? prix;
  item.currency = devise(offre.price);
  item.savings = Math.round(num(offre.cut) ?? 0);
  item.storeName = chaine(offre.shop?.name) ?? "";
  item.buyUrl = chaine(offre.url) ?? "";
  item.record = estRecord(offre);
  item.expiry = finOffre(offre);
  return true;
}

/**
 * La vitrine impose UNE offre par jeu : si elle vient d'un revendeur masqué, on redemande
 * toutes les offres de ces jeux (un seul appel) et on retient la meilleure autorisée. Un jeu
 * qui n'a plus aucune offre visible sort de la liste.
 */
async function retarifer(ctx, items) {
  if (!ctx.exclus.size) return items;
  const ids = items.filter((i) => ctx.exclus.has(i.storeName)).map((i) => i.gameId);
  if (!ids.length) return items;
  const entrees = new Map((await prixGroupes(ctx, ids)).map((e) => [e?.id, e]));
  return items.filter((item) => {
    if (!ctx.exclus.has(item.storeName)) return true;
    const entree = entrees.get(item.gameId);
    const offre = cheapest(entree, ctx.exclus);
    item.releve = releve(entree);
    return offre !== null && appliquerOffre(item, offre);
  });
}

/** Vitrine : une page de jeux, selon le tri choisi. */
export async function deals(ctx, page, tri) {
  const chemin = `deals/v2?country=${ctx.region}&offset=${page * PAGE}&limit=${PAGE}&sort=${triItad(tri)}`;
  const racine = await getJson(ctx, chemin);
  if (racine === null) return [];
  const liste = Array.isArray(racine) ? racine : tableau(racine.list);
  const items = liste
    .filter((it) => it?.type !== "dlc")
    .map(itemDepuisDeal)
    .filter((i) => i !== null);
  return retarifer(ctx, items);
}

/**
 * Jeux offerts : seuls les JEUX à 0 € comptent. La même tête de liste contient des DLC, des
 * bandes-son et des démos à 0 € (`type` `dlc` ou nul), qui ne sont pas des cadeaux au sens où
 * l'entend un joueur.
 */
export function lireCadeaux(liste, exclus) {
  return tableau(liste)
    .filter((it) => it?.type === "game")
    .map(itemDepuisDeal)
    .filter((i) => i !== null && i.price === 0 && i.normalPrice > 0 && !exclus.has(i.storeName))
    .slice(0, MAX_OFFERTS);
}

export async function giveaways(ctx) {
  const racine = await getJson(ctx, `deals/v2?country=${ctx.region}&offset=0&limit=60&sort=price`);
  return lireCadeaux(racine?.list, ctx.exclus);
}

const resultats = (reponse) => (Array.isArray(reponse) ? reponse : tableau(reponse?.results));

/** Autocomplétion : titre et jaquette, sans prix, donc un seul appel léger. */
export async function suggest(ctx, requete) {
  const q = requete.trim();
  if (q.length < 2) return [];
  const trouves = await getJson(ctx, `games/search/v1?title=${urlencode(q)}`);
  return resultats(trouves)
    .filter((g) => g?.type !== "dlc" && chaine(g?.id) !== null && chaine(g?.title) !== null)
    .slice(0, MAX_SUGGESTIONS)
    .map((g) => ({ gameId: g.id, title: g.title, coverUrl: chaine(g.assets?.boxart) }));
}

/** Recherche par titre : les jeux, puis la meilleure offre de chacun en un seul appel. */
export async function search(ctx, requete) {
  const q = requete.trim();
  if (!q) return [];
  const trouves = await getJson(ctx, `games/search/v1?title=${urlencode(q)}`);
  const gardes = resultats(trouves)
    .filter((g) => g?.type !== "dlc")
    .slice(0, MAX_RESULTATS);
  const ids = gardes.map((g) => chaine(g?.id)).filter((i) => i !== null);
  if (!ids.length) return [];
  const items = resultatsRecherche(gardes, await prixGroupes(ctx, ids), ctx.exclus);
  await daterLesJeuxSansOffre(ctx, items);
  return items;
}

/**
 * Les cartes de la recherche, dans l'ordre de pertinence du comparateur, chacune avec sa
 * meilleure offre autorisée.
 *
 * 🔑 Un jeu qu'AUCUNE boutique ne vend reste dans les résultats, sans prix : c'est le cas de tout
 * jeu pas encore sorti. Le filtrer le rendait introuvable, et donc impossible à mettre en
 * wishlist. Un jeu vendu seulement par des revendeurs masqués sort de la liste comme avant : l'y
 * laisser en « Aucune offre » noyait la recherche.
 */
export function resultatsRecherche(gardes, prix, exclus) {
  const parId = new Map(tableau(prix).map((e) => [chaine(e?.id), e]));
  const items = [];
  for (const jeu of gardes) {
    const gameId = chaine(jeu?.id);
    const title = chaine(jeu?.title);
    if (gameId === null || title === null) continue;
    const entree = parId.get(gameId);
    const offre = entree ? cheapest(entree, exclus) : null;
    const montant = num(offre?.price?.amount);
    if (montant === null && tableau(entree?.deals).length > 0) continue; // tout chez des revendeurs masqués
    const base = { gameId, title, coverUrl: chaine(jeu?.assets?.boxart), bannerUrl: null, sortie: null, releve: releve(entree) };
    items.push(
      montant === null
        ? {
            ...base,
            price: null,
            normalPrice: null,
            currency: "",
            savings: 0,
            storeName: "",
            buyUrl: "",
            record: false,
            expiry: null,
          }
        : {
            ...base,
            price: montant,
            normalPrice: num(offre.regular?.amount) ?? montant,
            currency: devise(offre.price),
            savings: Math.round(num(offre.cut) ?? 0),
            storeName: chaine(offre.shop?.name) ?? "",
            buyUrl: chaine(offre.url) ?? "",
            record: estRecord(offre),
            expiry: finOffre(offre),
          },
    );
  }
  return items;
}

/**
 * Donne leur sortie annoncée aux jeux sans offre qui ne sont pas encore sortis.
 *
 * 🔑 Le comparateur ne date pas un jeu à venir (`releaseDate` nul pour « Judas », 05/12/2026) :
 * on lui demande seulement son appid Steam, et Steam donne la date, en un seul appel pour tous.
 */
async function daterLesJeuxSansOffre(ctx, items) {
  const aDater = items.filter((it) => it.price === null).slice(0, MAX_DATES);
  if (!aDater.length) return;
  const appids = await Promise.all(
    aDater.map(async (it) => entier((await getJson(ctx, `games/info/v2?id=${urlencode(it.gameId)}`))?.appid)),
  );
  const parAppid = await sorties(ctx, appids.filter((a) => a !== null));
  aDater.forEach((it, i) => {
    const sortie = appids[i] === null ? null : (parAppid.get(appids[i]) ?? null);
    it.sortie = sortie?.comingSoon ? sortie : null;
  });
}
