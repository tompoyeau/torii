import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { MAX_ECRITURES } from "../src/memoire.js";
import { oublierEtat } from "../src/secours.js";
import worker from "../src/worker.js";
import { baseDeTest, limites } from "./outils.js";

const ORIGINE = "https://torii-igdb-proxy.toriiapp.workers.dev";
const PRIX = "games/prices/v3?country=FR";
const MINUTE = 60_000;
const HEURE = 60 * MINUTE;
const DEPART = Date.parse("2026-12-20T12:00:00Z");

const id = (n) => `018d937e-0000-7000-8000-${String(n).padStart(12, "0")}`;
const [A, B, C] = [id(1), id(2), id(3)];

let env;
let appels;
let itad;
let attentes;
const ctx = { waitUntil: (p) => attentes.push(p) };

/** Un ITAD qui vend chaque jeu demandé à `montant`, sauf `sansOffre`. */
const vend = (montant, { expiry = null, sansOffre = [] } = {}) => ({ corps }) =>
  Response.json(
    corps.filter((c) => !sansOffre.includes(c)).map((c) => ({ id: c, deals: [{ price: { amount: montant }, expiry }] })),
  );
const refuse = () => new Response("", { status: 429, headers: { "retry-after": "120" } });

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: DEPART });
  oublierEtat();
  appels = [];
  attentes = [];
  itad = vend(10);
  env = { ITAD_API_KEY: "secrete", MEMOIRE: baseDeTest(), ...limites() };
  const entrees = new Map();
  globalThis.caches = {
    default: {
      match: async (r) => entrees.get(r.url)?.clone(),
      put: async (r, reponse) => void entrees.set(r.url, reponse.clone()),
    },
  };
  globalThis.fetch = async (url, init) => {
    const appel = { url: new URL(url), corps: init.body ? JSON.parse(init.body) : null };
    appels.push(appel);
    return itad(appel);
  };
});

async function demander(chemin, corps, entetes = {}) {
  const init = { method: "POST", body: JSON.stringify(corps), headers: entetes };
  const r = await worker.fetch(new Request(`${ORIGINE}/itad/${chemin}`, init), env, ctx);
  await Promise.all(attentes.splice(0));
  return r;
}

async function passage() {
  await worker.scheduled({ scheduledTime: Date.now() }, env, ctx);
  await Promise.all(attentes.splice(0));
}

const avancer = (ms) => mock.timers.setTime(Date.now() + ms);
const montants = async (r) => Object.fromEntries((await r.json()).map((j) => [j.id, j.deals.map((d) => d.price.amount)]));
const ecritures = () => env.MEMOIRE.sqlite.prepare("SELECT coalesce(sum(n), 0) n FROM ecritures").get().n;

test("un jeu déjà demandé par un autre ne repart pas chez ITAD, même dans une autre liste", async () => {
  await demander(PRIX, [A, B]);
  itad = vend(20);
  const r = await demander(PRIX, [C, B]);
  assert.deepEqual(appels.map((a) => a.corps), [[A, B], [C]]);
  assert.deepEqual(await montants(r), { [B]: [10], [C]: [20] });
  assert.equal(r.headers.get("x-torii-releve"), null);
  assert.equal(appels[1].url.search, "?country=FR&key=secrete");
});

test("une liste ressert vingt minutes, une fiche cinq", async () => {
  await demander(PRIX, [A, B]);
  avancer(6 * MINUTE);
  await demander(PRIX, [A, B]);
  assert.equal(appels.length, 1);
  await demander(PRIX, [A]);
  assert.equal(appels.length, 2, "une fiche redemande");
  avancer(15 * MINUTE);
  await demander(PRIX, [A, B]);
  assert.deepEqual(appels[2].corps, [B], "A vient d'être rafraîchi par la fiche");
});

test("une promo terminée n'est plus servie, fuseau compris", async () => {
  itad = vend(10, { expiry: "2026-12-20T13:05:00+01:00" }); // 12 h 05 UTC
  await demander(PRIX, [A, B]);
  avancer(4 * MINUTE);
  await demander(PRIX, [A, B]);
  assert.equal(appels.length, 1);
  avancer(MINUTE);
  await demander(PRIX, [A, B]);
  assert.equal(appels.length, 2);
});

test("un jeu sans offre est retenu comme tel", async () => {
  itad = vend(10, { sansOffre: [B] });
  await demander(PRIX, [A, B]);
  const r = await demander(PRIX, [A, B]);
  assert.equal(appels.length, 1);
  assert.deepEqual(await montants(r), { [A]: [10] });
});

test("chaque pays a ses prix", async () => {
  await demander(PRIX, [A, B]);
  await demander("games/prices/v3?country=US", [A, B]);
  assert.equal(appels.length, 2);
});

test("ITAD refuse : ce qu'on sait, daté du plus ancien, sans les promos finies", async () => {
  itad = vend(10, { expiry: "2026-12-20T12:30:00Z" });
  await demander(PRIX, [A]);
  avancer(40 * MINUTE);
  itad = vend(20);
  await demander(PRIX, [B]);
  itad = refuse;
  const r = await demander(PRIX, [A, B, C]);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-torii-releve"), String(DEPART / 1000));
  assert.equal(r.headers.get("x-torii-reprise"), "120");
  assert.deepEqual(await montants(r), { [A]: [], [B]: [20] });

  const avant = appels.length;
  assert.equal((await demander(PRIX, [C])).status, 429, "rien de connu");
  assert.equal(appels.length, avant, "pendant la pause, aucun appel");
  avancer(7 * HEURE);
  itad = refuse;
  assert.equal((await demander(PRIX, [A])).status, 429, "trop vieux pour servir");
});

test("abonnements : jamais une réponse incomplète, le client la croirait entière", async () => {
  const SUBS = "games/subs/v1?country=FR";
  itad = () => Response.json([{ id: A, subs: [{ id: 6, name: "Game Pass", leaving: null }] }]);
  await demander(SUBS, [A, B]);
  assert.equal((await (await demander(SUBS, [B, A])).json())[0].subs[0].name, "Game Pass");
  assert.equal(appels.length, 1);
  itad = refuse;
  assert.equal((await demander(SUBS, [A, C])).status, 429);
});

test("appids Steam : trouvé, inconnu et non tranché ne se confondent pas", async () => {
  const LOOKUP = "lookup/id/shop/61/v1";
  itad = () => Response.json({ "app/1": A, "app/2": null });
  await demander(LOOKUP, ["app/1", "app/2", "app/3"]);
  avancer(2 * HEURE);
  itad = () => Response.json({ "app/3": C });
  const r = await demander(LOOKUP, ["app/1", "app/2", "app/3"]);
  assert.deepEqual(appels[1].corps, ["app/3"]);
  assert.deepEqual(await r.json(), { "app/1": A, "app/2": null, "app/3": C });
});

test("une recherche et une description servent à tous, sans que la question soit écrite", async () => {
  const chercher = async (chemin) => {
    const r = await worker.fetch(new Request(`${ORIGINE}/itad/${chemin}`), env, ctx);
    await Promise.all(attentes.splice(0));
    return r;
  };
  const autreCentre = () => (globalThis.caches.default = { match: async () => undefined, put: async () => {} });
  itad = () => Response.json([{ id: A, title: "Red Dead Redemption" }]);
  await chercher("games/search/v1?title=Red%20Dead");
  autreCentre();
  assert.equal((await (await chercher("games/search/v1?title=red%20dead")).json())[0].id, A);
  assert.equal(appels.length, 1);
  const lignes = env.MEMOIRE.sqlite.prepare("SELECT * FROM memoire").all();
  assert.equal(lignes.length, 1);
  assert.match(lignes[0].cle, /^[0-9a-f]{64}$/);

  avancer(7 * HEURE);
  itad = refuse;
  const r = await chercher("games/search/v1?title=red%20dead");
  assert.equal(r.headers.get("x-torii-releve"), String(DEPART / 1000), "ITAD refuse : la dernière réponse, datée");
});

test("une question inhabituelle passe par le chemin ordinaire", async () => {
  await demander("games/prices/v3?country=FR&deals=true", [A]);
  await demander("games/prices/v3?country=FR&deals=true", [A]);
  await demander(PRIX, ["pas-un-identifiant"]);
  assert.equal(appels.length, 3);
  assert.equal(env.MEMOIRE.sqlite.prepare("SELECT count(*) n FROM memoire").get().n, 0);
});

test("base en panne : les prix arrivent quand même", async () => {
  env.MEMOIRE = { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error("D1"); } };
  const r = await demander(PRIX, [A, B]);
  assert.deepEqual(await montants(r), { [A]: [10], [B]: [10] });
});

test("sans base, rien ne change", async () => {
  delete env.MEMOIRE;
  assert.equal((await demander(PRIX, [A])).status, 200);
  await passage();
  assert.equal(appels.length, 1);
});

test("la part d'écritures du jour épuisée, on lit encore mais on n'écrit plus", async () => {
  await demander(PRIX, [A, B]);
  env.MEMOIRE.sqlite.prepare("UPDATE ecritures SET n = ?").run(MAX_ECRITURES);
  await demander(PRIX, [B, C]);
  await demander(PRIX, [B, C]);
  assert.deepEqual(appels.map((a) => a.corps), [[A, B], [C], [C]]);
  assert.equal(ecritures(), MAX_ECRITURES);
});

test("relire ne coûte aucune écriture avant six heures", async () => {
  await demander(PRIX, [A, B]);
  const n = ecritures();
  avancer(5 * MINUTE);
  await demander(PRIX, [A, B]);
  assert.equal(ecritures(), n);
});

test("les visiteurs ont leur propre plafond, compté seulement si ITAD est appelé", async () => {
  const cles = [];
  const note = (nom, success = true) => ({ limit: async ({ key }) => (cles.push(`${nom}:${key}`), { success }) });
  Object.assign(env, { RL_VISITEUR: note("un"), RL_VISITEURS: note("tous"), RL_COMPTE: note("compte"), RL_WEB: note("web") });
  const visiteur = { "x-torii-part": "visiteur", "cf-connecting-ip": "203.0.113.9" };
  await demander(PRIX, [A, B], visiteur);
  await demander(PRIX, [A, B], visiteur);
  assert.deepEqual(cles, ["un:203.0.113.9", "tous:visiteurs"]);
  await demander(PRIX, [C], { "x-torii-part": "compte-1" });
  assert.deepEqual(cles.slice(2), ["compte:compte-1", "web:web"]);

  env.RL_VISITEUR = note("un", false);
  avancer(30 * MINUTE);
  const avant = appels.length;
  const r = await demander(PRIX, [A, B], visiteur);
  assert.ok(r.headers.get("x-torii-releve"), "au-delà, ce que la mémoire sait");
  assert.equal(appels.length, avant);
  assert.equal(cles.filter((c) => c.startsWith("tous")).length, 1, "le plafond commun n'est pas entamé");
});

test("les jeux redemandés sont rafraîchis d'avance, puis oubliés", async () => {
  await demander(PRIX, [A, B, C]);
  await passage();
  assert.equal(appels.length, 1, "demandés une seule fois : pas suivis");

  avancer(6 * HEURE);
  await demander(PRIX, [A, B]);
  avancer(15 * MINUTE);
  itad = vend(5);
  await passage();
  assert.deepEqual([...appels.at(-1).corps].sort(), [A, B]);
  const avant = appels.length;
  avancer(10 * MINUTE);
  assert.deepEqual(await montants(await demander(PRIX, [A, B])), { [A]: [5], [B]: [5] });
  assert.equal(appels.length, avant, "le joueur n'a rien fait demander");

  avancer(25 * HEURE);
  await passage();
  await passage();
  assert.equal(appels.length, avant, "plus demandés depuis un jour");
});

test("le rafraîchissement respecte la pause d'ITAD", async () => {
  await demander(PRIX, [A]);
  avancer(6 * HEURE);
  await demander(PRIX, [A]);
  avancer(15 * MINUTE);
  itad = refuse;
  await demander(PRIX, [B]);
  const avant = appels.length;
  await passage();
  assert.equal(appels.length, avant);
});

test("la nuit, ce qui ne peut plus servir s'en va", async () => {
  await demander(PRIX, [A]);
  mock.timers.setTime(Date.parse("2026-12-29T04:00:00Z"));
  await passage();
  assert.equal(env.MEMOIRE.sqlite.prepare("SELECT count(*) n FROM memoire").get().n, 0);
});
