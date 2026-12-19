import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { oublierEtat, sansOffresFinies } from "../src/secours.js";
import worker from "../src/worker.js";

const ORIGINE = "https://proxy.example";
let entrees;
let appels;
let itad;

const json = (donnees, status = 200, headers = {}) => new Response(JSON.stringify(donnees), { status, headers });

/** Un cache en mémoire qui retient aussi la durée demandée, pour la vérifier. */
beforeEach(() => {
  oublierEtat();
  entrees = new Map();
  appels = [];
  itad = () => json({});
  globalThis.caches = {
    default: {
      match: async (r) => entrees.get(r.url)?.clone(),
      put: async (r, reponse) => void entrees.set(r.url, reponse.clone()),
    },
  };
  globalThis.fetch = async (url, init) => {
    appels.push({ url: String(url), corps: init?.body ?? null });
    return itad();
  };
});

async function demander(chemin, corps) {
  const attentes = [];
  const libre = { limit: async () => ({ success: true }) };
  const init = corps ? { method: "POST", body: JSON.stringify(corps) } : {};
  const reponse = await worker.fetch(
    new Request(`${ORIGINE}/itad/${chemin}`, init),
    { ITAD_API_KEY: "secrete", RL_TOTAL: libre, RL_AMONT: libre },
    { waitUntil: (p) => attentes.push(p) },
  );
  await Promise.all(attentes);
  return reponse;
}

const PRIX = "games/prices/v3?country=FR";
const prix = (montant, expiry = null) => [{ id: "a", deals: [{ price: { amount: montant }, expiry }] }];
const refus = (headers = {}) => new Response("", { status: 429, headers });
const duree = (r) => Number(r.headers.get("cache-control").match(/max-age=(\d+)/)?.[1] ?? 0);

test("une correspondance Steam se garde 30 jours, une absence six heures", async () => {
  itad = () => json({ found: true, game: { id: "a" } });
  assert.equal(duree(await demander("games/lookup/v1?appid=220")), 30 * 86400);
  await demander("games/lookup/v1?appid=220");
  assert.equal(appels.length, 1, "la seconde demande sort du cache");

  itad = () => json({ found: false });
  assert.equal(duree(await demander("games/lookup/v1?appid=999")), 6 * 3600);
});

test("les prix ne sortent jamais du cache tant qu'ITAD répond", async () => {
  itad = () => json(prix(10));
  await demander(PRIX, ["a"]);
  itad = () => json(prix(8));
  const r = await demander(PRIX, ["a"]);
  assert.equal((await r.json())[0].deals[0].price.amount, 8);
  assert.equal(r.headers.get("x-torii-releve"), null);
  assert.equal(appels.length, 2);
});

test("un refus sert les derniers prix connus, datés, avec le vrai délai", async () => {
  itad = () => json(prix(10));
  await demander(PRIX, ["a", "b"]);
  itad = () => refus({ "retry-after": "143" });
  const r = await demander(PRIX, ["b", "a"]); // l'ordre ne compte pas
  assert.equal(r.status, 200);
  assert.equal((await r.json())[0].deals[0].price.amount, 10);
  assert.ok(Math.abs(Number(r.headers.get("x-torii-releve")) - Date.now() / 1000) < 5);
  assert.equal(r.headers.get("x-torii-reprise"), "143");
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("rien de connu : le refus part avec son délai, sans se faire passer pour la limite par IP", async () => {
  itad = () => refus({ "retry-after": "200" });
  const r = await demander(PRIX, ["a"]);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get("retry-after"), "200");
  assert.ok(!(await r.text()).includes("trop de requêtes"));
});

test("pendant la pause, plus aucun appel ne part, même depuis un autre processus", async () => {
  itad = () => refus();
  assert.equal((await demander(PRIX, ["a"])).headers.get("retry-after"), "60");
  oublierEtat(); // un autre processus n'a que le cache
  itad = () => json({ list: [] });
  assert.equal((await demander("deals/v2?country=FR")).status, 429);
  assert.equal(appels.length, 1);
});

test("une panne d'ITAD sert aussi la dernière réponse, sans mettre en pause", async () => {
  itad = () => json(prix(10));
  await demander(PRIX, ["a"]);
  itad = () => json({}, 503);
  assert.equal((await demander(PRIX, ["a"])).status, 200);
  itad = () => {
    throw new Error("réseau");
  };
  assert.equal((await demander(PRIX, ["a"])).status, 200);
  assert.equal((await demander(PRIX, ["z"])).status, 502);
  itad = () => json(prix(7));
  assert.equal((await demander(PRIX, ["a"])).headers.get("x-torii-releve"), null);
});

test("un autre pays n'a jamais les prix d'ici", async () => {
  itad = () => json(prix(10));
  await demander(PRIX, ["a"]);
  itad = () => refus();
  assert.equal((await demander("games/prices/v3?country=US", ["a"])).status, 429);
});

test("une offre terminée disparaît du secours", () => {
  const instant = Date.parse("2026-12-19T12:00:00Z");
  const finie = { expiry: "2026-12-19T12:00:00+01:00" };
  const encore = { expiry: "2026-12-19T18:00:00+01:00" };
  const groupe = JSON.stringify([{ id: "a", deals: [finie, encore, { expiry: null }] }]);
  assert.equal(JSON.parse(sansOffresFinies("games/prices/v3", groupe, instant))[0].deals.length, 2);
  const vitrine = JSON.stringify({ list: [{ deal: finie }, { deal: encore }] });
  assert.equal(JSON.parse(sansOffresFinies("deals/v2", vitrine, instant)).list.length, 1);
  assert.equal(sansOffresFinies("games/search/v1", "pas du json", instant), "pas du json");
});

test("un endpoint hors liste est toujours refusé, et la clé ne sort jamais", async () => {
  assert.equal((await demander("waitlist/games/v1")).status, 403);
  itad = () => json({ list: [] });
  const r = await demander("deals/v2?country=FR&key=autre");
  assert.ok(appels[0].url.includes("key=secrete"));
  assert.ok(!(await r.text()).includes("secrete"));
});
