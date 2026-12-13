import assert from "node:assert/strict";
import { test } from "node:test";
import { chercher, ranger, selection } from "../src/lib/gamePass.ts";

const jeu = (id, titre, studio = null) => ({ id, titre, titreCourt: titre.toLowerCase(), studio, jaquette: null, paquet: null });
const JEUX = [
  jeu("1", "Édition perdue"), jeu("2", "Hades II", "Supergiant"), jeu("3", "Morrowind"),
  jeu("4", "Morrowind"), jeu("5", "Hades"), jeu("6", "9 Kings"), jeu("7", "Zoo"),
];
const ids = (l) => l.map((j) => j.id);

test("de A à Z : sans accents, et un seul produit par jeu", () => {
  assert.deepEqual(ids(ranger(JEUX, "az", ["7"], "fr")), ["6", "1", "5", "2", "3", "7"]);
});

test("les ajouts d'abord, dans l'ordre de Microsoft, puis le reste de A à Z", () => {
  assert.deepEqual(ids(ranger(JEUX, "ajouts", ["7", "2"], "fr")), ["7", "2", "6", "1", "5", "3"]);
});

test("une sélection passe les fiches pas encore arrivées", () => {
  const connus = new Map(JEUX.map((j) => [j.id, j]));
  assert.deepEqual(ids(selection(["4", "inconnu", "3", "5"], connus)), ["4", "5"]);
});

test("recherche par titre ou studio, accents et ponctuation ignorés", () => {
  assert.deepEqual(ids(chercher(JEUX, "edition")), ["1"]);
  assert.deepEqual(ids(chercher(JEUX, "super giant")), ["2"]);
  assert.deepEqual(ids(chercher(JEUX, "  ")), ids(JEUX));
  assert.deepEqual(chercher(JEUX, "!!"), []);
});
