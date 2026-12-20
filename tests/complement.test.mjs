import assert from "node:assert/strict";
import { test } from "node:test";
import { champsDuComplement } from "../src/lib/complement.ts";

const fiche = { gameId: "a", title: "Jeu", prices: [], screenshots: [], description: "Texte de Steam", heroUrl: null, aCompleter: true };
const igdb = { description: "IGDB text", heroUrl: "https://images.igdb.com/h.jpg", genre: "Tir", screenshots: ["c1"] };

test("IGDB comble la fiche sans remplacer ce que Steam a donné", () => {
  const plus = champsDuComplement(fiche, igdb);
  assert.equal(plus.description, "Texte de Steam");
  assert.equal(plus.heroUrl, igdb.heroUrl);
  assert.equal(plus.genre, "Tir");
  assert.deepEqual(plus.screenshots, ["c1"]);
  assert.equal(plus.aCompleter, false);
});

test("sans réponse d'IGDB, la fiche cesse d'attendre et ne perd rien", () => {
  const complete = { ...fiche, ...champsDuComplement(fiche, null) };
  assert.equal(complete.aCompleter, false);
  assert.equal(complete.description, "Texte de Steam");
  assert.deepEqual(complete.screenshots, []);
});
