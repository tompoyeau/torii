/**
 * Torii — la visite sans compte de la version web.
 *
 * La Boutique s'ouvre sans compte, mais chaque page coûte des appels au comparateur, dont le quota
 * est commun à tous les joueurs. Un visiteur passe donc un contrôle anti-robot en arrivant, et reçoit
 * un laissez-passer d'une journée, que le Worker Boutique (`store/`) exige à chaque appel.
 *
 * 🔑 Rien n'est écrit en base : `visite.<identifiant>.<expiration>.<signature>`, signé au poivre comme
 * le laissez-passer d'inscription. L'identifiant est tiré au hasard et ne désigne personne : il sert à
 * plafonner un laissez-passer que plusieurs machines se partageraient.
 *
 * Il n'est pas lié à l'adresse IP : un téléphone en change en sortant de chez soi.
 */

import { captchaValide } from "./captcha.js";
import { body, fail, hmac, json, now, sameHash } from "./lib.js";

export const DUREE_VISITE = 86_400;
const FORME = /^visite\.([0-9a-f]{16})\.(\d{1,12})\.([0-9a-f]{64})$/;

/** `POST /v1/visite` — un laissez-passer contre un jeton anti-robot. */
export async function ouvrirVisite(request, env) {
  const data = await body(request);
  if (!(await captchaValide(env, data?.captcha, request.headers.get("cf-connecting-ip"), "visite"))) {
    return fail(403, "captcha_refuse", "La vérification anti-robot n'a pas abouti. Réessaie.");
  }
  const hasard = [...crypto.getRandomValues(new Uint8Array(8))].map((o) => o.toString(16).padStart(2, "0")).join("");
  const charge = `visite.${hasard}.${now() + DUREE_VISITE}`;
  return json({ jeton: `${charge}.${await hmac(charge, env.PEPPER)}`, duree: DUREE_VISITE });
}

/** `GET /v1/visite` — pour `store/` : ce laissez-passer (`Authorization: Visite …`) est-il valable ? */
export async function lireVisite(request, env) {
  const entete = request.headers.get("authorization") ?? "";
  const m = entete.startsWith("Visite ") ? entete.slice("Visite ".length).match(FORME) : null;
  const valable =
    m && Number(m[2]) >= now() && sameHash(await hmac(`visite.${m[1]}.${m[2]}`, env.PEPPER), m[3]);
  if (!valable) return fail(401, "visite_requise", "Cette visite n'a pas passé la vérification anti-robot.");
  return json({ visite: m[1] });
}
