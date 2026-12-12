import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { menage } from "../src/auth.js";
import { adresseJetable } from "../src/jetables.js";
import { CODES_PAR_RESEAU, COMPTES_PAR_RESEAU, ENVOIS_PAR_JOUR, reseau } from "../src/quotas.js";
import { appeler, environnement, plein } from "./outils.js";

const reel = globalThis.fetch;
/** Le contrôle anti-robot répond oui au jeton « bon », non au reste. */
beforeEach(() => {
  globalThis.fetch = async (_url, init) =>
    Response.json({
      success: new URLSearchParams(init.body).get("response") === "bon",
      action: "connexion",
      hostname: "app.torii-app.fr",
    });
});
afterEach(() => {
  globalThis.fetch = reel;
});

const code = (env, email, options = {}) =>
  appeler(env, "/v1/auth/request-code", { email, captcha: options.captcha ?? "bon" }, options);

/** Du code au laissez-passer d'inscription. */
async function jusquAuPseudo(env, email, options = {}) {
  const { devCode } = await code(env, email, options);
  return appeler(env, "/v1/auth/verify", { email, code: devCode, deferProfile: true }, options);
}

async function inscrire(env, email, displayName, options = {}) {
  const { signupToken } = await jusquAuPseudo(env, email, options);
  return appeler(env, "/v1/auth/signup", { signupToken, displayName }, options);
}

const nombre = (env, table) => env.DB.brut.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const compteur = (env, cle) => env.DB.brut.prepare("SELECT n FROM quotas_jour WHERE cle = ?").get(cle)?.n ?? 0;
const ipv4 = (i) => `198.51.${Math.floor(i / 250)}.${i % 250}`;

test("un compte se crée depuis une page web, et rien n'existe avant le pseudo", async () => {
  const env = environnement();
  const etape = await jusquAuPseudo(env, "a@exemple.fr", { web: true });
  assert.equal(etape.needsProfile, true);
  assert.equal(etape.token, undefined);
  assert.equal(nombre(env, "accounts"), 0);

  const fini = await appeler(env, "/v1/auth/signup", { signupToken: etape.signupToken, displayName: "Alix" }, { web: true });
  assert.equal(fini.status, 200);
  assert.equal(fini.created, true);
  assert.equal(fini.account.displayName, "Alix");
  assert.equal((await appeler(env, "/v1/me", undefined, { web: true, jeton: fini.token, methode: "GET" })).status, 200);
});

test("le compte créé sur le web sert dans l'application, et inversement", async () => {
  const env = environnement();
  await inscrire(env, "a@exemple.fr", "Alix", { web: true });
  const appli = await jusquAuPseudo(env, "a@exemple.fr");
  assert.equal(appli.created, false);
  assert.equal(appli.account.displayName, "Alix");

  await inscrire(env, "b@exemple.fr", "Bao", { ip: "203.0.113.2" });
  const web = await jusquAuPseudo(env, "b@exemple.fr", { ip: "203.0.113.2", web: true });
  assert.equal(web.account.displayName, "Bao");
});

test("une version web d'avant, restée ouverte, ne crée pas de compte à moitié", async () => {
  const env = environnement();
  const { devCode } = await code(env, "a@exemple.fr", { web: true });
  const r = await appeler(env, "/v1/auth/verify", { email: "a@exemple.fr", code: devCode }, { web: true });
  assert.equal(r.status, 403);
  assert.equal(r.error, "compte_inexistant");
  assert.equal(nombre(env, "accounts"), 0);
});

test("un ancien client de l'application s'inscrit toujours comme avant", async () => {
  const env = environnement();
  const { devCode } = await code(env, "a@exemple.fr");
  const r = await appeler(env, "/v1/auth/verify", { email: "a@exemple.fr", code: devCode });
  assert.equal(r.status, 200);
  assert.ok(r.token);
});

test("le compte se supprime depuis une page web", async () => {
  const env = environnement();
  const { token } = await inscrire(env, "a@exemple.fr", "Alix", { web: true });
  assert.equal((await appeler(env, "/v1/me", undefined, { web: true, jeton: token, methode: "DELETE" })).status, 200);
  assert.equal(nombre(env, "accounts"), 0);
  assert.equal(nombre(env, "sessions"), 0);
});

test("sans contrôle anti-robot, une page n'obtient rien et ne consomme aucun compteur partagé", async () => {
  let globales = 0;
  const env = environnement({ RL_CODE_GLOBAL: { limit: async () => ({ success: ++globales > 0 }) } });
  const r = await code(env, "a@exemple.fr", { web: true, captcha: "faux" });
  assert.equal(r.error, "captcha_refuse");
  assert.equal(globales, 0);
  assert.equal(nombre(env, "quotas_jour"), 0);
  assert.equal(nombre(env, "login_codes"), 0);
});

test("chaque provenance a sa limite à la minute", async () => {
  const cles = [];
  const env = environnement({ RL_CODE_GLOBAL: { limit: async ({ key }) => (cles.push(key), { success: true }) } });
  await code(env, "a@exemple.fr", { web: true });
  await code(env, "b@exemple.fr");
  assert.deepEqual(cles, ["web", "appli"]);

  const sature = environnement({ RL_CODE_GLOBAL: plein });
  assert.equal((await code(sature, "a@exemple.fr")).error, "trop_de_requetes");
  assert.equal(nombre(sature, "quotas_jour"), 0);
});

test("une réserve vidée d'un côté laisse l'autre entière, et n'écrit plus rien", async () => {
  const env = environnement();
  for (let i = 0; i < ENVOIS_PAR_JOUR.appli; i++) {
    assert.equal((await code(env, `robot${i}@exemple.fr`, { ip: ipv4(i) })).status, 200, `envoi ${i}`);
  }
  const lignes = nombre(env, "quotas_jour");
  const refus = await code(env, "encore@exemple.fr", { ip: "192.0.2.7" });
  assert.equal(refus.status, 429);
  assert.equal(refus.error, "envois_epuises");
  assert.equal(compteur(env, "envois:appli"), ENVOIS_PAR_JOUR.appli);
  assert.equal(nombre(env, "quotas_jour"), lignes);
  assert.equal((await code(env, "humain@exemple.fr", { web: true, ip: "192.0.2.8" })).status, 200);
});

test("les deux réserves ensemble ne dépassent pas l'offre d'envoi", () => {
  assert.ok(ENVOIS_PAR_JOUR.web + ENVOIS_PAR_JOUR.appli <= 100);
});

test("des demandes simultanées ne dépassent pas le plafond", async () => {
  const env = environnement();
  const envois = await Promise.all(Array.from({ length: 30 }, (_, i) => code(env, `r${i}@exemple.fr`)));
  assert.equal(envois.filter((r) => r.status === 200).length, CODES_PAR_RESEAU);
});

test("une connexion internet est limitée en codes, sans gêner les autres", async () => {
  const env = environnement();
  for (let i = 0; i < CODES_PAR_RESEAU; i++) assert.equal((await code(env, `a${i}@exemple.fr`)).status, 200);
  assert.equal((await code(env, "b@exemple.fr")).error, "codes_epuises");
  assert.equal(compteur(env, "envois:appli"), CODES_PAR_RESEAU, "un refus ne consomme pas la réserve");
  assert.equal((await code(env, "b@exemple.fr", { ip: "203.0.113.2" })).status, 200);
});

test("une connexion internet est limitée en comptes, pas en connexions", async () => {
  const env = environnement();
  const noms = ["Alix", "Bao", "Cleo", "Dune"];
  for (let i = 0; i < COMPTES_PAR_RESEAU; i++) {
    assert.equal((await inscrire(env, `a${i}@exemple.fr`, noms[i], { web: true })).status, 200);
  }
  assert.equal((await inscrire(env, "z@exemple.fr", "Zoe", { web: true })).error, "comptes_epuises");
  assert.equal(nombre(env, "accounts"), COMPTES_PAR_RESEAU);
  assert.ok((await jusquAuPseudo(env, "a0@exemple.fr", { web: true })).token);
});

test("un pseudo refusé ne compte pas comme un compte créé", async () => {
  const env = environnement();
  await inscrire(env, "a@exemple.fr", "Alix", { ip: "203.0.113.2" });
  const { signupToken } = await jusquAuPseudo(env, "b@exemple.fr", { web: true });
  for (let i = 0; i < COMPTES_PAR_RESEAU + 1; i++) {
    const r = await appeler(env, "/v1/auth/signup", { signupToken, displayName: "alix" }, { web: true });
    assert.equal(r.error, "pseudo_pris");
  }
  assert.equal((await appeler(env, "/v1/auth/signup", { signupToken, displayName: "Bao" }, { web: true })).status, 200);
});

test("les adresses jetables sont refusées, sauf pour un compte qui existe déjà", async () => {
  const env = environnement();
  assert.equal((await code(env, "x@yopmail.com", { web: true })).error, "adresse_jetable");
  assert.equal(nombre(env, "quotas_jour"), 0);
  env.DB.brut.exec(
    "INSERT INTO accounts (id, email, display_name, friend_code, created_at) VALUES ('1', 'x@yopmail.com', 'Ancien', 'AAAA', 0)",
  );
  assert.equal((await code(env, "x@yopmail.com", { web: true })).status, 200);

  assert.equal(adresseJetable("x@sous.domaine.mailinator.com"), true);
  for (const bonne of ["x@gmail.com", "x@proton.me", "x@simplelogin.com", "x@duck.com", "x@monyopmail.com", "x@nf"]) {
    assert.equal(adresseJetable(bonne), false, bonne);
  }
});

test("l'e-mail part dans la langue de l'interface, en français si elle n'est pas dite", async () => {
  const env = environnement({ RESEND_API_KEY: "cle", EMAIL_FROM: "torii@exemple.fr" });
  const envois = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    envois.push(JSON.parse(init.body));
    return Response.json({ id: "1" });
  };
  const demander = (email, langue) => appeler(env, "/v1/auth/request-code", { email, langue });
  assert.deepEqual(await demander("a@exemple.fr", "en"), { status: 200, ok: true, sent: true });
  await demander("b@exemple.fr", "fr");
  await demander("c@exemple.fr");
  await demander("d@exemple.fr", { toString: "constructor" });

  const [anglais, ...francais] = envois;
  assert.match(anglais.subject, /^\d{6} — your Torii sign-in code$/);
  for (const partie of [anglais.text, anglais.html]) {
    assert.ok(partie.includes(anglais.subject.slice(0, 6)));
    assert.doesNotMatch(partie, /valable|connexion/);
  }
  assert.equal(francais.length, 3);
  for (const m of francais) assert.match(m.subject, /^\d{6} — ton code de connexion Torii$/);
});

test("un réseau : l'adresse en IPv4, le préfixe /64 en IPv6", () => {
  assert.equal(reseau("203.0.113.9"), "203.0.113.9");
  assert.equal(reseau("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(reseau("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(reseau("2001:0DB8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(reseau("2001:db8::1"), "2001:db8:0:0::/64");
  assert.notEqual(reseau("2001:db8:1:3::1"), reseau("2001:db8:1:2::1"));
});

test("aucune adresse IP n'est écrite, et le ménage efface les jours passés", async () => {
  const env = environnement();
  await code(env, "a@exemple.fr", { ip: "203.0.113.77" });
  const cles = env.DB.brut.prepare("SELECT cle FROM quotas_jour").all().map((l) => l.cle);
  assert.equal(cles.length, 2);
  assert.ok(cles.every((c) => !c.includes("203.0.113")));

  await menage(env);
  assert.equal(nombre(env, "quotas_jour"), 2, "le jour en cours reste");
  env.DB.brut.exec("UPDATE quotas_jour SET jour = jour - 1");
  await menage(env);
  assert.equal(nombre(env, "quotas_jour"), 0);
});
