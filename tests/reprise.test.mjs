import assert from "node:assert/strict";
import { test } from "node:test";
import { delaiAvantReprise, estAujourdhui, plusAncienReleve } from "../src/lib/reprise.ts";

test("l'heure annoncée est celle du prix le plus ancien", () => {
  assert.equal(plusAncienReleve([{}, { releve: null }]), null);
  assert.equal(plusAncienReleve([{ releve: 200 }, {}, { releve: 100 }]), 100);
});

test("le premier essai suit le comparateur, les suivants s'espacent", () => {
  assert.equal(delaiAvantReprise(143, 0), 143);
  assert.equal(delaiAvantReprise(1, 0), 10);
  assert.equal(delaiAvantReprise(1, 1), 30);
  assert.equal(delaiAvantReprise(1, 2), 60);
  assert.equal(delaiAvantReprise(90, 2), 90);
  assert.equal(delaiAvantReprise(1, 50), 600);
});

test("un relevé d'avant minuit est d'hier", () => {
  const minuitCinq = new Date(2026, 11, 20, 0, 5);
  const a = (h, m, jour) => new Date(2026, 11, jour, h, m).getTime() / 1000;
  assert.equal(estAujourdhui(a(0, 1, 20), minuitCinq), true);
  assert.equal(estAujourdhui(a(23, 50, 19), minuitCinq), false);
});
