/** Ce qu'il faut pour faire tourner l'API hors de Cloudflare : une vraie base SQLite en mémoire. */

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";

/** Une base D1 vide, au schéma du service. `base.brut` donne accès à SQLite directement. */
export function nouvelleBase() {
  const brut = new DatabaseSync(":memory:");
  brut.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const prepare = (sql, valeurs = []) => ({
    bind: (...v) => prepare(sql, v),
    first: async () => brut.prepare(sql).get(...valeurs) ?? null,
    all: async () => ({ results: brut.prepare(sql).all(...valeurs) }),
    run: async () => brut.prepare(sql).run(...valeurs),
  });
  return { brut, prepare: (sql) => prepare(sql), batch: (requetes) => Promise.all(requetes.map((r) => r.run())) };
}

export const libre = { limit: async () => ({ success: true }) };
export const plein = { limit: async () => ({ success: false }) };

/** Le service, codes rendus dans la réponse au lieu de partir par e-mail. */
export const environnement = (autres = {}) => ({
  PEPPER: "poivre",
  DEV_CODES: "1",
  TURNSTILE_SECRET: "secret",
  TURNSTILE_HOSTNAMES: "app.torii-app.fr",
  DB: nouvelleBase(),
  LIBS: { list: async () => ({ objects: [], truncated: false }), delete: async () => {} },
  RL_API: libre,
  RL_CODE: libre,
  RL_CODE_GLOBAL: libre,
  RL_COMPTE: libre,
  RL_ECRITURE: libre,
  ...autres,
});

/** Un appel à l'API. `web` : depuis une page, donc avec `Origin`. */
export async function appeler(env, chemin, corps, { ip = "203.0.113.1", web = false, jeton, methode = "POST" } = {}) {
  const headers = { "cf-connecting-ip": ip };
  if (web) headers.origin = "https://app.torii-app.fr";
  if (jeton) headers.authorization = `Bearer ${jeton}`;
  const requete = new Request(`https://torii-api.topo-host.com${chemin}`, {
    method: methode,
    headers,
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const reponse = await worker.fetch(requete, env, { waitUntil: () => {} });
  return { status: reponse.status, ...(await reponse.json()) };
}
