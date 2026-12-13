import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { LISTES, formulesDe, formulesGamePass, titreNormalise } from "../src/gamepass.js";
import { contexte, installerReseau, repartirDeZero, reponseJson } from "./outils.js";

beforeEach(() => repartirDeZero());

// ⚠️ Les mêmes cas que `metadata/gamepass.rs` (`titres_normalises`) : les deux doivent s'accorder.
test("un titre se réduit au jeu : ni édition, ni plateforme, ni marque déposée", () => {
  const cas = [
    ["Hades", "hades"],
    ["Hades II", "hades ii"],
    ["Hollow Knight: Voidheart Edition", "hollow knight"],
    ["Hollow Knight: Edition Coeur-du-Vide", "hollow knight"],
    ["Hollow Knight: Silksong", "hollow knight silksong"],
    ["Forza Horizon 5 Édition standard", "forza horizon 5"],
    ["Forza Horizon 5 Standard Edition", "forza horizon 5"],
    ["Assassin’s Creed IV Black Flag - Édition Gold", "assassin s creed iv black flag"],
    ["Assassin's Creed® IV Black Flag", "assassin s creed iv black flag"],
    ["Minecraft Dungeons for Windows + Launcher", "minecraft dungeons"],
    ["Arkheron (Game Preview)", "arkheron"],
    ["Batman™: Arkham Knight", "batman arkham knight"],
    ["Spider-Man: Miles Morales", "spider man miles morales"],
    ["Warhammer 40,000: Darktide", "warhammer 40 000 darktide"],
    ["The Elder Scrolls V: Skyrim Special Edition", "the elder scrolls v skyrim"],
    ["Fallout: New Vegas Ultimate Edition", "fallout new vegas"],
    ["Mass Effect: Andromeda Deluxe Edition", "mass effect andromeda"],
    ["Diablo III: Reaper of Souls – Ultimate Evil Edition", "diablo iii reaper of souls"],
    ["Drop Duchy - Complete Edition", "drop duchy"],
    ["", ""],
  ];
  for (const [titre, attendu] of cas) assert.equal(titreNormalise(titre), attendu, titre);
});

const listes = {
  essential: new Set(["HADES"]),
  premium: new Set(["HADES", "HADES2", "AWO-PC-NON"]),
  ultimate: new Set(["HADES", "HADES2", "AWO-CONSOLE", "AWO-PC"]),
  pc: new Set(["HADES", "HADES2", "AWO-PC"]),
};

test("les formules : celles des produits du même titre, version console et PC réunies", () => {
  const produits = [
    { id: "HADES2", titre: "Hades II" },
    { id: "HADES", titre: "Hades" },
  ];
  assert.deepEqual(formulesDe("Hades", produits, listes), ["essential", "premium", "ultimate", "pc"]);
  assert.deepEqual(formulesDe("Hades II", produits, listes), ["premium", "ultimate", "pc"]);

  const awo = [
    { id: "AWO-CONSOLE", titre: "A Way Out" },
    { id: "AWO-PC", titre: "A Way Out" },
  ];
  assert.deepEqual(formulesDe("A Way Out", awo, listes), ["ultimate", "pc"]);
});

test("un titre différent ne prête pas ses formules, même s'il est dans une liste", () => {
  assert.deepEqual(formulesDe("Hollow Knight", [{ id: "HADES", titre: "Hades" }], listes), []);
  assert.deepEqual(formulesDe("", [{ id: "HADES", titre: "" }], listes), []);
});

/** Microsoft simulé : les quatre listes et la recherche du Store. */
function microsoft({ panneListes = false } = {}) {
  return installerReseau(async (url) => {
    if (url.startsWith("https://catalog.gamepass.com/sigls/v2")) {
      if (panneListes) return new Response("panne", { status: 500 });
      const sigl = new URL(url).searchParams.get("id");
      const formule = Object.keys(LISTES).find((f) => LISTES[f] === sigl);
      return reponseJson([{ siglId: sigl, title: "Liste" }, ...[...listes[formule]].map((id) => ({ id }))]);
    }
    if (url.startsWith("https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest")) {
      return reponseJson({
        Results: [
          { ProductFamilyName: "Games", Products: [{ ProductId: "HADES", Title: "Hades" }] },
          { ProductFamilyName: "Games", Products: [{ ProductId: "HADES2", Title: "Hades II" }, { Title: "sans id" }] },
        ],
      });
    }
  });
}

test("les listes de la région se lisent une fois, la recherche porte le titre", async () => {
  const { appels } = microsoft();
  const ctx = contexte({ region: "DE" });
  assert.deepEqual(await formulesGamePass(ctx, "Hades"), { formules: ["essential", "premium", "ultimate", "pc"] });
  assert.deepEqual(await formulesGamePass(ctx, "Hades II"), { formules: ["premium", "ultimate", "pc"] });

  const listesLues = appels.filter((a) => a.url.includes("sigls/v2"));
  assert.equal(listesLues.length, 4);
  assert.ok(listesLues.every((a) => a.url.includes("market=DE")));
  const recherches = appels.filter((a) => a.url.includes("autosuggest"));
  assert.equal(recherches.length, 2);
  assert.ok(recherches[1].url.includes("market=DE") && recherches[1].url.includes("query=Hades%20II"));
});

test("Microsoft en panne : rien, et rien de mémorisé", async () => {
  microsoft({ panneListes: true });
  const ctx = contexte();
  assert.equal(await formulesGamePass(ctx, "Hades"), null);
  const { appels } = microsoft();
  assert.deepEqual((await formulesGamePass(ctx, "Hades")).formules.length, 4);
  assert.equal(appels.filter((a) => a.url.includes("sigls/v2")).length, 4);
});
