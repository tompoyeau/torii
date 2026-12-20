import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import worker from "../src/index.js";
import { DUREE_VISITE } from "../src/visite.js";
import { appeler, environnement } from "./outils.js";

const reel = globalThis.fetch;
let reponse;
let demandes;
beforeEach(() => {
  reponse = { success: true, action: "visite", hostname: "app.torii-app.fr" };
  demandes = 0;
  globalThis.fetch = async () => {
    demandes++;
    return Response.json(reponse);
  };
});
afterEach(() => {
  globalThis.fetch = reel;
  mock.timers.reset();
});

const ouvrir = (env, captcha = "jeton") => appeler(env, "/v1/visite", { captcha }, { web: true });

/** Ce que demande `store/` : ce laissez-passer est-il valable ? */
async function verifier(env, entete) {
  const requete = new Request("https://torii-api.topo-host.com/v1/visite", { headers: entete ? { authorization: entete } : {} });
  const r = await worker.fetch(requete, env, { waitUntil: () => {} });
  return { status: r.status, ...(await r.json()) };
}

test("un contrôle réussi donne un laissez-passer que le service reconnaît", async () => {
  const env = environnement();
  const { status, jeton, duree } = await ouvrir(env);
  assert.equal(status, 200);
  assert.equal(duree, DUREE_VISITE);
  const v = await verifier(env, `Visite ${jeton}`);
  assert.equal(v.status, 200);
  assert.equal(v.visite, jeton.split(".")[1]);
  assert.notEqual((await ouvrir(env)).jeton.split(".")[1], v.visite, "chaque visite a son identifiant");
});

test("sans contrôle réussi, pas de laissez-passer", async () => {
  const env = environnement();
  for (const refus of [{ success: false }, { action: "connexion" }, { hostname: "ailleurs.example" }]) {
    reponse = { success: true, action: "visite", hostname: "app.torii-app.fr", ...refus };
    const r = await ouvrir(env);
    assert.deepEqual([r.status, r.error, r.jeton], [403, "captcha_refuse", undefined], JSON.stringify(refus));
  }
  demandes = 0;
  assert.equal((await ouvrir(env, null)).status, 403);
  assert.equal((await appeler(env, "/v1/visite")).status, 403);
  assert.equal(demandes, 0, "sans jeton, rien à demander à Cloudflare");
});

test("le contrôle de la visite ne sert pas à demander un code de connexion", async () => {
  const r = await appeler(environnement(), "/v1/auth/request-code", { email: "a@example.com", captcha: "jeton" }, { web: true });
  assert.equal(r.status, 403);
});

test("un laissez-passer retouché, d'un autre serveur ou mal formé est refusé", async () => {
  const env = environnement();
  const { jeton } = await ouvrir(env);
  const [, id, fin, signature] = jeton.split(".");
  for (const faux of [
    null,
    jeton,
    `Bearer ${jeton}`,
    "Visite ",
    `Visite visite.${id}.${Number(fin) + 1}.${signature}`,
    `Visite visite.${"0".repeat(16)}.${fin}.${signature}`,
    `Visite visite.${id}.${fin}.${"0".repeat(64)}`,
    `Visite ${jeton}x`,
  ]) {
    assert.equal((await verifier(env, faux)).status, 401, String(faux));
  }
  assert.equal((await verifier(environnement({ PEPPER: "autre" }), `Visite ${jeton}`)).status, 401);
});

test("un laissez-passer vaut une journée", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 20) });
  const env = environnement();
  const { jeton } = await ouvrir(env);
  mock.timers.tick(DUREE_VISITE * 1000);
  assert.equal((await verifier(env, `Visite ${jeton}`)).status, 200);
  mock.timers.tick(1000);
  assert.equal((await verifier(env, `Visite ${jeton}`)).status, 401);
});

test("un laissez-passer n'ouvre aucun compte", async () => {
  const env = environnement();
  const { jeton } = await ouvrir(env);
  for (const jetonSession of [jeton, `Visite ${jeton}`]) {
    assert.equal((await appeler(env, "/v1/me", undefined, { methode: "GET", jeton: jetonSession })).status, 401);
  }
});
