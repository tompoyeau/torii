/**
 * Les prix d'une wishlist, pour la version web : le portage de `metadata::store::wishlist` et
 * `wishlist_custom` côté application.
 *
 * 🔑 Ce Worker ne sait pas qui suit quoi. Le front lit la wishlist sur le compte (`torii-api`)
 * et ne demande ici que les prix d'une liste d'identifiants ITAD : une réponse publique, comme
 * toutes celles de ce Worker, qui ne dépend que de la région et des revendeurs masqués.
 */

import { cheapest, devise, prixGroupes, releve } from "./itad.js";
import { chaine, num } from "./lib.js";

/**
 * Une tranche d'ITAD par appel (sa limite), et une adresse de ~7,5 Ko : le front découpe les
 * grosses wishlists en plusieurs appels, chacun mémorisé à part.
 */
export const MAX_PRIX = 200;

/**
 * Prix d'un jeu tels que les rend l'application dans un `WishlistItem` : meilleure offre hors
 * revendeurs masqués, et plus bas historique toutes boutiques confondues.
 */
export function prixDepuisEntree(entree, exclus) {
  const prix = {
    price: null,
    normalPrice: null,
    savings: 0,
    storeName: "",
    buyUrl: "",
    historyLow: num(entree?.historyLow?.all?.amount),
    currency: devise(entree?.historyLow?.all),
    releve: releve(entree),
  };
  const offre = cheapest(entree, exclus);
  const montant = num(offre?.price?.amount);
  if (montant !== null) {
    prix.price = montant;
    prix.currency = devise(offre.price);
    prix.normalPrice = num(offre?.regular?.amount) ?? montant;
    prix.savings = Math.round(num(offre?.cut) ?? 0);
    prix.storeName = chaine(offre?.shop?.name) ?? "";
    prix.buyUrl = chaine(offre?.url) ?? "";
  }
  return prix;
}

/** `{ prices: { [id]: prix } }` pour ces jeux. Un jeu qu'ITAD n'a pas rendu est absent. */
export async function prixWishlist(ctx, ids) {
  const prices = {};
  for (const entree of await prixGroupes(ctx, ids)) {
    const id = chaine(entree?.id);
    if (id) prices[id] = prixDepuisEntree(entree, ctx.exclus);
  }
  return { prices };
}
