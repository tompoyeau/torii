import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_JEUX, normaliserJeux, setHorsLauncher } from "../src/horsLauncher.js";

test("un jeu garde ses champs, bornés, sans ce qui ne vaut que pour un appareil", () => {
  const [jeu] = normaliserJeux([
    {
      id: "detected:red-dead-redemption-2",
      title: "  Red Dead Redemption 2 ",
      launchTarget: "E:\\Games\\Red Dead Redemption 2\\RDR2.exe",
      installDir: "E:\\Games\\Red Dead Redemption 2",
      coverUrl: "https://images.igdb.com/x.jpg",
      year: 2018,
      screenshots: ["https://a/1.jpg", "", 42],
      installed: false,
      favorite: true,
    },
  ]);
  assert.deepEqual(jeu, {
    id: "detected:red-dead-redemption-2",
    title: "Red Dead Redemption 2",
    launchTarget: "E:\\Games\\Red Dead Redemption 2\\RDR2.exe",
    launchArgs: null,
    installDir: "E:\\Games\\Red Dead Redemption 2",
    coverUrl: "https://images.igdb.com/x.jpg",
    heroUrl: null,
    genre: null,
    description: null,
    developer: null,
    year: 2018,
    screenshots: ["https://a/1.jpg"],
  });
});

test("un jeu ajouté sans exécutable reste : on le possède sans l'avoir installé", () => {
  const [jeu] = normaliserJeux([{ id: "manual:hades", title: "Hades" }]);
  assert.equal(jeu.launchTarget, "");
});

test("id hors launcher, titre et unicité exigés", () => {
  const jeux = normaliserJeux([
    { id: "steam:620", title: "Portal 2" },
    { id: "manual:", title: "Vide" },
    { id: "manual:a/b", title: "Slash" },
    { id: "manual:sans-titre", title: "  " },
    { id: "manual:élden-ring", title: "Elden Ring" },
    { id: "manual:élden-ring", title: "Doublon" },
    null,
  ]);
  assert.deepEqual(
    jeux.map((j) => [j.id, j.title]),
    [["manual:élden-ring", "Elden Ring"]],
  );
  assert.deepEqual(normaliserJeux("pas une liste"), []);
});

test("la liste est bornée, l'année farfelue oubliée", () => {
  const enorme = Array.from({ length: MAX_JEUX + 10 }, (_, i) => ({ id: `manual:j${i}`, title: `J${i}` }));
  assert.equal(normaliserJeux(enorme).length, MAX_JEUX);
  assert.equal(normaliserJeux([{ id: "manual:x", title: "X", year: 3000 }])[0].year, null);
});

/** Une base D1 en mémoire, juste ce qu'il faut pour la table `hors_launcher`. */
function fausseBase() {
  const lignes = new Map();
  return {
    lignes,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.startsWith("INSERT")) {
                const [compte, items, quand] = args;
                if (lignes.has(compte)) return { meta: { changes: 0 } };
                lignes.set(compte, { items, version: 1, updated_at: quand });
                return { meta: { changes: 1 } };
              }
              const [items, quand, compte, version] = args;
              const ligne = lignes.get(compte);
              if (!ligne || ligne.version !== version) return { meta: { changes: 0 } };
              lignes.set(compte, { items, version: version + 1, updated_at: quand });
              return { meta: { changes: 1 } };
            },
            async first() {
              return lignes.get(args[0]) ?? null;
            },
          };
        },
      };
    },
  };
}

function put(donnees) {
  return new Request("https://api.test/v1/me/hors-launcher", { method: "PUT", body: JSON.stringify(donnees) });
}

test("deux PC qui écrivent en même temps : le second est refusé, avec la version à relire", async () => {
  const env = { DB: fausseBase() };
  const session = { accountId: "a1" };
  const jeu = { id: "manual:hades", title: "Hades" };

  let r = await (await setHorsLauncher(put({ items: [jeu], version: 0 }), env, session)).json();
  assert.deepEqual(r, { applique: true, version: 1 });

  // Le second PC avait lu la liste vide (version 0) : refusé.
  r = await (await setHorsLauncher(put({ items: [], version: 0 }), env, session)).json();
  assert.deepEqual(r, { applique: false, version: 1 });
  assert.equal(JSON.parse(env.DB.lignes.get("a1").items).length, 1, "la liste n'a pas été effacée");

  r = await (await setHorsLauncher(put({ items: [], version: 1 }), env, session)).json();
  assert.deepEqual(r, { applique: true, version: 2 });

  const mauvaise = await setHorsLauncher(put({ items: "x", version: 2 }), env, session);
  assert.equal(mauvaise.status, 400);
});
