import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import worker, { oublierSessions } from "../src/index.js";
import { installerReseau, repartirDeZero, reponseJson } from "./outils.js";

const JETON = "Bearer jeton-valide";
const VISITE = "Visite visite-valide";
const libre = { limit: async () => ({ success: true }) };
const plein = { limit: async () => ({ success: false }) };

/** Un environnement complet : la session `jeton-valide` et la visite `visite-valide` existent, le reste est refusé. */
function environnement(autres = {}) {
  const verifications = [];
  return {
    verifications,
    RL_IP: libre,
    RL_COMPTE: libre,
    ORIGINES: "https://app.torii-app.fr",
    AUTH: {
      fetch: async (url, init) => {
        verifications.push({ url, headers: init.headers });
        if (url.endsWith("/v1/visite") && init.headers.authorization === VISITE) return reponseJson({ visite: "v1" });
        if (init.headers.authorization !== JETON) return reponseJson({ error: "non_connecte" }, 401);
        return reponseJson({ account: { id: "compte-1" } });
      },
    },
    ...autres,
  };
}

const exec = { waitUntil: (p) => p };

function appeler(env, chemin, { jeton = JETON, origine, methode = "GET", ip } = {}) {
  const headers = {};
  if (jeton) headers.authorization = jeton;
  if (origine) headers.origin = origine;
  if (ip) headers["cf-connecting-ip"] = ip;
  return worker.fetch(new Request(`https://torii-store.topo-host.com${chemin}`, { method: methode, headers }), env, exec);
}

const suggestions = () => reponseJson({ results: [{ id: "a", title: "Hades", type: "game" }] });

beforeEach(() => {
  repartirDeZero();
  oublierSessions();
});

test("un visiteur a la Boutique, et rien de ce qui sert un compte", async () => {
  const { appels, proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/suggest?q=hades", { jeton: VISITE })).status, 200);
  assert.equal(env.verifications.length, 1);
  const avant = appels.length;
  for (const chemin of ["/v1/owned?appId=1", "/v1/meta?appId=1", "/v1/prices?ids=1", "/v1/releases?appids=1", "/v1/players/1"]) {
    assert.equal((await appeler(env, chemin, { jeton: VISITE })).status, 401, chemin);
    assert.equal((await appeler(env, chemin, { jeton: null })).status, 401, chemin);
  }
  assert.equal(appels.length, avant);
  assert.equal(env.verifications.length, 1, "un laissez-passer vérifié ne se revérifie pas à chaque requête");
});

test("sans être passé par le contrôle anti-robot, un visiteur n'obtient rien", async () => {
  const { appels, proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  for (const jeton of [null, "Visite faux"]) {
    for (const chemin of ["/v1/suggest?q=hades", "/v1/home", "/v1/game/018d937f-2997-7131-b8b9-7c8af4825fa8", "/v1/id-for-steam/1"]) {
      const r = await appeler(env, chemin, { jeton });
      assert.deepEqual([r.status, (await r.json()).error], [403, "visite_requise"], `${jeton} ${chemin}`);
    }
  }
  assert.equal(appels.length, 0, "rien n'est parti au comparateur");
});

test("un jeton périmé reste un refus : c'est ce qui apprend au front que la session est finie", async () => {
  const { appels, proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/suggest?q=hades", { jeton: "Bearer faux" })).status, 401);
  assert.equal((await appeler(env, "/v1/suggest?q=hades", { jeton: "autre chose" })).status, 401);
  assert.equal(appels.length, 0);
});

test("un visiteur est limité par connexion : en IPv6, changer d'adresse n'y change rien", async () => {
  const { proxy } = installerReseau(suggestions);
  const cles = [];
  const env = environnement({ PROXY: proxy, RL_COMPTE: { limit: async ({ key }) => (cles.push(key), { success: true }) } });
  await appeler(env, "/v1/suggest?q=ha", { jeton: VISITE, ip: "2001:db8:1:2::a" });
  await appeler(env, "/v1/suggest?q=ha", { jeton: VISITE, ip: "2001:db8:1:2:ffff::b" });
  await appeler(env, "/v1/suggest?q=ha");
  assert.deepEqual(cles, ["visiteur:2001:db8:1:2::/64", "visite:v1", "visiteur:2001:db8:1:2::/64", "visite:v1", "compte-1"]);
});

test("avec une session, la réponse arrive sous les noms de champs de l'application", async () => {
  const { proxy } = installerReseau(suggestions);
  const r = await appeler(environnement({ PROXY: proxy }), "/v1/suggest?q=hades");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), [{ gameId: "a", title: "Hades", coverUrl: null }]);
});

test("une session vérifiée ne relit pas la base à chaque requête", async () => {
  const { proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  await appeler(env, "/v1/suggest?q=ha");
  await appeler(env, "/v1/suggest?q=hb");
  assert.equal(env.verifications.length, 1);
});

test("torii-api en panne n'est pas un refus : personne n'est déconnecté", async () => {
  const { proxy } = installerReseau(suggestions);
  const env = environnement({
    PROXY: proxy,
    AUTH: {
      fetch: async () => {
        throw new Error("panne");
      },
    },
  });
  const r = await appeler(env, "/v1/suggest?q=hades");
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "indisponible");
});

test("la vérification garde l'adresse du client, pour ses limites par IP", async () => {
  const { proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  await appeler(env, "/v1/suggest?q=hades", { ip: "203.0.113.9" });
  assert.equal(env.verifications[0].headers["cf-connecting-ip"], "203.0.113.9");
});

test("les limites répondent 429 avec Retry-After", async () => {
  installerReseau(suggestions);
  const parIp = await appeler(environnement({ RL_IP: plein }), "/v1/suggest?q=hades");
  assert.equal(parIp.status, 429);
  assert.equal(parIp.headers.get("retry-after"), "60");
  const parCompte = await appeler(environnement({ RL_COMPTE: plein }), "/v1/suggest?q=hades");
  assert.equal(parCompte.status, 429);
});

test("un binding oublié se voit tout de suite", async () => {
  for (const manque of ["RL_IP", "RL_COMPTE", "AUTH"]) {
    const r = await appeler(environnement({ [manque]: undefined }), "/v1/suggest?q=hades");
    assert.equal(r.status, 500, manque);
    assert.equal((await r.json()).error, "mal_configure");
  }
});

test("CORS : seulement les pages listées", async () => {
  installerReseau(suggestions);
  const env = environnement();
  const permise = await appeler(env, "/v1", { origine: "https://app.torii-app.fr" });
  assert.equal(permise.headers.get("access-control-allow-origin"), "https://app.torii-app.fr");
  const autre = await appeler(env, "/v1", { origine: "https://ailleurs.example" });
  assert.equal(autre.headers.get("access-control-allow-origin"), null);

  const avant = await appeler(env, "/v1/home", { origine: "https://app.torii-app.fr", methode: "OPTIONS", jeton: null });
  assert.equal(avant.status, 204);
  assert.equal(avant.headers.get("access-control-allow-headers"), "authorization");
});

test("les erreurs portent aussi les en-têtes CORS, sinon le front ne les lirait pas", async () => {
  installerReseau(suggestions);
  const r = await appeler(environnement(), "/v1/home", { origine: "https://app.torii-app.fr", jeton: "Bearer faux" });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://app.torii-app.fr");
});

test("seul GET est accepté, et une route inconnue répond 404", async () => {
  const env = environnement();
  assert.equal((await appeler(env, "/v1/home", { methode: "POST" })).status, 405);
  assert.equal((await appeler(env, "/v1/rien")).status, 404);
  assert.equal((await appeler(env, "/__cache/itad/pause")).status, 404);
  assert.equal((await appeler(env, "/constructor")).status, 404);
});

test("les paramètres invalides sont refusés avant tout appel", async () => {
  const { appels, proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/shelf?kind=rien")).status, 400);
  assert.equal((await appeler(env, "/v1/shelf?kind=genre")).status, 400);
  assert.equal((await appeler(env, "/v1/browse?tags=1&sort=price")).status, 400);
  assert.equal((await appeler(env, "/v1/extras")).status, 400);
  assert.equal((await appeler(env, "/v1/game/pas..un..id")).status, 400);
  assert.equal(appels.length, 0);
});

test("un grand appid et un grand tag passent", async () => {
  const urls = [];
  const { proxy } = installerReseau((url) => {
    urls.push(url);
    if (url.includes("populartags")) return reponseJson([]);
    if (url.includes("GetItems") || url.includes("IStoreQueryService")) return reponseJson({ response: { store_items: [] } });
    return reponseJson({});
  });
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/shelf?kind=genre&tag=1100687")).status, 200);
  assert.equal((await appeler(env, "/v1/extras?appId=1091500&tags=1100687,122")).status, 200);
  assert.ok(urls.some((u) => decodeURIComponent(u).includes('"tagids":[1100687]')));
});

test("ce qu'un utilisateur a demandé sert aux autres", async () => {
  const { appels, proxy } = installerReseau(suggestions);
  const env = environnement({ PROXY: proxy });
  await appeler(env, "/v1/suggest?q=Hades");
  await appeler(env, "/v1/suggest?q=hades");
  assert.equal(appels.length, 1, "la casse ne compte pas");
});

test("une réponse incomplète ne se mémorise pas, et se signale", async () => {
  let reponse = () => new Response("", { status: 500 });
  const { appels, proxy } = installerReseau(() => reponse());
  const env = environnement({ PROXY: proxy });
  const panne = await appeler(env, "/v1/suggest?q=hades");
  assert.equal(panne.status, 200);
  assert.equal(panne.headers.get("x-torii-partiel"), "1");
  assert.deepEqual(await panne.json(), []);

  reponse = suggestions;
  const r = await appeler(env, "/v1/suggest?q=hades");
  assert.equal(r.headers.get("x-torii-partiel"), null);
  assert.equal((await r.json()).length, 1);
  assert.equal(appels.length, 2);
});

test("les revendeurs masqués font partie de la clé de cache", async () => {
  const { proxy } = installerReseau((url) => {
    if (url.includes("games/search")) return reponseJson([{ id: "a", title: "Hades", type: "game" }]);
    return reponseJson([{ id: "a", deals: [
      { shop: { name: "JoyBuggy" }, price: { amount: 1 } },
      { shop: { name: "GOG" }, price: { amount: 2 } },
    ] }]);
  });
  const env = environnement({ PROXY: proxy });
  const tous = await (await appeler(env, "/v1/search?q=hades&region=FR")).json();
  const sans = await (await appeler(env, "/v1/search?q=hades&region=FR&exclus=JoyBuggy")).json();
  assert.equal(tous[0].storeName, "JoyBuggy");
  assert.equal(sans[0].storeName, "GOG");
});

test("une fiche sans le comparateur répond 503, pour que le front propose de réessayer", async () => {
  const { proxy } = installerReseau(() => new Response("", { status: 429 }));
  const r = await appeler(environnement({ PROXY: proxy }), "/v1/game/018d937f-2997-7131-b8b9-7c8af4825fa8");
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "indisponible");
});

test("région et langue : une valeur inattendue retombe sur les défauts de l'application", async () => {
  const urls = [];
  const { proxy } = installerReseau((url) => {
    urls.push(url);
    return reponseJson({ list: [] });
  });
  await appeler(environnement({ PROXY: proxy }), "/v1/deals?region=../x&langue=klingon");
  assert.ok(urls[0].includes("country=US"));
});

test("fiche d'un jeu possédé : il faut un jeu, et l'absence de lien est une réponse, pas une panne", async () => {
  const { proxy } = installerReseau(() => reponseJson([]));
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/owned")).status, 400);
  const r = await appeler(env, "/v1/owned?titre=VALORANT");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { fiche: null });
});

test("un appid connu passe directement, sans interroger IGDB", async () => {
  const { appels } = installerReseau((url) =>
    url.includes("GetNewsForApp") ? reponseJson({ appnews: { newsitems: [] } }) : reponseJson({ response: { store_items: [] } }),
  );
  const r = await appeler(environnement(), "/v1/owned?appId=620");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).fiche.appId, 620);
  assert.ok(!appels.some((a) => a.url.includes("igdb") || a.corps));
});

test("descriptif et joueurs en ce moment passent eux aussi par la session", async () => {
  const { proxy } = installerReseau((url) =>
    url.includes("GetNumberOfCurrentPlayers")
      ? reponseJson({ response: { result: 1, player_count: 12 } })
      : reponseJson([{ id: 1, name: "VALORANT", summary: "Un jeu de tir." }]),
  );
  const env = environnement({ PROXY: proxy });
  assert.equal((await appeler(env, "/v1/meta")).status, 400);
  assert.equal((await appeler(env, "/v1/players/1", { jeton: null })).status, 401);
  assert.equal((await (await appeler(env, "/v1/meta?titre=VALORANT")).json()).meta.description, "Un jeu de tir.");
  assert.equal((await (await appeler(env, "/v1/players/1")).json()).joueurs, 12);
});

test("une erreur interne ne décrit rien au client", async () => {
  const env = environnement({
    RL_COMPTE: {
      limit: async () => {
        throw new Error("détail interne");
      },
    },
  });
  const r = await appeler(env, "/v1/suggest?q=hades");
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes("détail interne"));
});

test("prix d'une wishlist : les identifiants sont filtrés, et un jeu absent d'ITAD n'a pas de prix", async () => {
  repartirDeZero();
  const corps = [];
  const { proxy } = installerReseau(async (url, init) => {
    if (url.includes("games/prices/v3")) {
      corps.push(JSON.parse(init.body));
      return reponseJson([
        {
          id: "018d937f-0000-7000-8000-000000000001",
          historyLow: { all: { amount: 9.99, currency: "EUR" } },
          deals: [
            { shop: { name: "Revendeur" }, price: { amount: 7, currency: "EUR" }, regular: { amount: 20 }, cut: 65, url: "https://r" },
            { shop: { name: "Steam" }, price: { amount: 10, currency: "EUR" }, regular: { amount: 20 }, cut: 50, url: "https://s" },
          ],
        },
      ]);
    }
  });
  const env = environnement({ PROXY: proxy });
  const ids = "018D937F-0000-7000-8000-000000000001,pas-un-id!,018d937f-0000-7000-8000-000000000002";
  const reponse = await appeler(env, `/v1/prices?region=FR&exclus=Revendeur&ids=${ids}`);
  assert.equal(reponse.status, 200);
  assert.deepEqual(corps, [["018d937f-0000-7000-8000-000000000001", "018d937f-0000-7000-8000-000000000002"]]);
  assert.deepEqual(await reponse.json(), {
    prices: {
      "018d937f-0000-7000-8000-000000000001": {
        price: 10,
        normalPrice: 20,
        savings: 50,
        storeName: "Steam",
        buyUrl: "https://s",
        historyLow: 9.99,
        currency: "EUR",
        releve: null,
      },
    },
  });
});

test("comparateur saturé : les prix de secours du proxy sortent datés, sans être mémorisés", async () => {
  repartirDeZero();
  const id = "018d937f-0000-7000-8000-000000000001";
  const entree = [{ id, deals: [{ shop: { name: "Steam" }, price: { amount: 10, currency: "EUR" }, url: "https://s" }] }];
  let secours = { "x-torii-releve": "1797000000", "x-torii-reprise": "143" };
  const { appels, proxy } = installerReseau(async () => reponseJson(entree, 200, secours));
  const env = environnement({ PROXY: proxy });

  const r = await appeler(env, `/v1/prices?region=FR&ids=${id}`, { origine: "https://app.torii-app.fr" });
  assert.equal((await r.json()).prices[id].releve, 1_797_000_000);
  assert.equal(r.headers.get("x-torii-partiel"), "1");
  assert.equal(r.headers.get("x-torii-reprise"), "143");
  assert.ok(r.headers.get("access-control-expose-headers").includes("x-torii-reprise"));

  // Le comparateur répond de nouveau : la demande suivante a les prix du moment.
  secours = {};
  const suite = await appeler(env, `/v1/prices?region=FR&ids=${id}`);
  assert.equal((await suite.json()).prices[id].releve, null);
  assert.equal(suite.headers.get("x-torii-partiel"), null);
  assert.equal(appels.length, 2);
});

test("un refus dont le proxy tient la pause n'empêche pas les autres questions", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(
    async () => new Response("", { status: 429, headers: { "retry-after": "90", "x-torii-reprise": "90" } }),
  );
  const env = environnement({ PROXY: proxy });
  const r = await appeler(env, "/v1/suggest?q=hades");
  assert.equal(r.headers.get("x-torii-reprise"), "90");
  await appeler(env, "/v1/suggest?q=celeste");
  assert.equal(appels.length, 2);
});

test("prix d'une wishlist vide : aucune question au comparateur", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(async () => reponseJson([]));
  const reponse = await appeler(environnement({ PROXY: proxy }), "/v1/prices?ids=");
  assert.deepEqual(await reponse.json(), { prices: {} });
  assert.equal(appels.length, 0);
});

test("sorties d'une wishlist : appids filtrés, dédoublonnés, une seule question à Steam", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(async (url) => {
    if (url.includes("GetItems")) {
      return reponseJson({
        response: {
          store_items: [
            { appid: 10, release: { steam_release_date: 1_800_000_000, is_coming_soon: true, coming_soon_display: "date_quarter" } },
            { appid: 20, release: { steam_release_date: 1_600_000_000 } },
          ],
        },
      });
    }
  });
  const reponse = await appeler(environnement({ PROXY: proxy }), "/v1/releases?appids=20,10,x,10,0");
  assert.equal(reponse.status, 200);
  assert.deepEqual(await reponse.json(), {
    releases: {
      10: { releaseDate: 1_800_000_000, releaseDisplay: "date_quarter", releaseText: null, comingSoon: true },
      20: { releaseDate: 1_600_000_000, releaseDisplay: "date_full", releaseText: null, comingSoon: false },
    },
  });
  const steam = appels.filter((a) => a.url.includes("GetItems"));
  assert.equal(steam.length, 1);
  const question = JSON.parse(new URL(steam[0].url).searchParams.get("input_json"));
  assert.deepEqual(question.ids, [{ appid: 10 }, { appid: 20 }]);
});

test("sorties d'une wishlist : Steam en panne n'est pas « aucune date »", async () => {
  repartirDeZero();
  const { proxy } = installerReseau(async () => new Response("panne", { status: 500 }));
  const reponse = await appeler(environnement({ PROXY: proxy }), "/v1/releases?appids=10");
  assert.equal(reponse.status, 503);
});

test("sorties d'une wishlist vide : aucune question à Steam", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(async () => reponseJson({}));
  const reponse = await appeler(environnement({ PROXY: proxy }), "/v1/releases?appids=");
  assert.deepEqual(await reponse.json(), { releases: {} });
  assert.equal(appels.length, 0);
});

test("abonnements : un appel pour le lot, un jeu non cité n'a aucun abonnement", async () => {
  repartirDeZero();
  const corps = [];
  const { appels, proxy } = installerReseau(async (url, init) => {
    if (url.includes("games/subs/v1")) {
      corps.push(JSON.parse(init.body));
      return reponseJson([
        { id: "018D937F-0000-7000-8000-000000000001", subs: [{ id: 6, name: "Game Pass", leaving: "2027-02-26T18:00:00+00:00" }, { name: "sans id" }] },
      ]);
    }
  });
  const ids = "018d937f-0000-7000-8000-000000000002,pas-un-id!,018D937F-0000-7000-8000-000000000001";
  const reponse = await appeler(environnement({ PROXY: proxy }), `/v1/subs?region=FR&ids=${ids}`);
  assert.equal(reponse.status, 200);
  assert.deepEqual(corps, [["018d937f-0000-7000-8000-000000000001", "018d937f-0000-7000-8000-000000000002"]]);
  assert.ok(appels.some((a) => a.url.includes("games/subs/v1?country=FR")));
  assert.deepEqual(await reponse.json(), {
    subs: {
      "018d937f-0000-7000-8000-000000000001": [{ id: 6, name: "Game Pass", leaving: "2027-02-26T18:00:00+00:00" }],
      "018d937f-0000-7000-8000-000000000002": [],
    },
  });
});

test("abonnements : le comparateur en panne n'est pas « dans aucun abonnement »", async () => {
  repartirDeZero();
  const { proxy } = installerReseau(async () => new Response("panne", { status: 500 }));
  const reponse = await appeler(environnement({ PROXY: proxy }), "/v1/subs?ids=018d937f-0000-7000-8000-000000000001");
  assert.equal(reponse.status, 503);
});

test("formules du Game Pass : par titre, gardées pour tout le monde", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(async (url) => {
    if (url.includes("sigls/v2")) return reponseJson([{ siglId: "x" }, { id: "HADES" }]);
    if (url.includes("autosuggest")) return reponseJson({ Results: [{ Products: [{ ProductId: "HADES", Title: "Hades" }] }] });
  });
  const env = environnement({ PROXY: proxy });
  const reponse = await appeler(env, "/v1/gamepass?region=FR&titre=Hades");
  assert.equal(reponse.status, 200);
  assert.deepEqual(await reponse.json(), { formules: ["essential", "premium", "ultimate", "pc"] });
  const avant = appels.length;
  await appeler(env, "/v1/gamepass?region=FR&titre=Hades%E2%84%A2");
  assert.equal(appels.length, avant);
});

test("formules du Game Pass : sans titre, aucune question à Microsoft ; en panne, 503", async () => {
  repartirDeZero();
  const { appels, proxy } = installerReseau(async () => new Response("panne", { status: 500 }));
  const env = environnement({ PROXY: proxy });
  assert.deepEqual(await (await appeler(env, "/v1/gamepass?titre=%20")).json(), { formules: [] });
  assert.equal(appels.length, 0);
  assert.equal((await appeler(env, "/v1/gamepass?titre=Hades")).status, 503);
});

test("adresse Instant Gaming : ouverte aux visiteurs, gardée, et sans aucun prix", async () => {
  const carte =
    '<article class="item"><a class="cover" href="https://www.instant-gaming.com/fr/2-acheter-hades-ii-pc-steam/">' +
    '<span class="title" title="Hades II - PC (Steam)">x</span><div class="price">19.99&nbsp;€</div></article>';
  const { appels, proxy } = installerReseau(async (url) => (url.includes("instant-gaming.com") ? new Response(carte) : undefined));
  const env = environnement({ PROXY: proxy });
  const chemin = "/v1/instant-gaming?region=FR&langue=fr&titre=Hades%20II";
  const reponse = await appeler(env, chemin, { jeton: VISITE });
  assert.equal(reponse.status, 200);
  assert.deepEqual(await reponse.json(), { lien: "https://www.instant-gaming.com/fr/2-acheter-hades-ii-pc-steam/" });
  const avant = appels.length;
  await appeler(env, chemin);
  assert.equal(appels.length, avant, "la même question ne repart pas");
  assert.equal((await appeler(env, chemin, { jeton: null })).status, 403, "le contrôle anti-robot reste exigé");
});

test("adresse Instant Gaming : le site en panne donne 503, pas « absent »", async () => {
  const { proxy } = installerReseau(async () => new Response("panne", { status: 500 }));
  assert.equal((await appeler(environnement({ PROXY: proxy }), "/v1/instant-gaming?titre=Hades", { jeton: VISITE })).status, 503);
});
