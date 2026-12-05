import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_STEAM, normaliserJeu, normaliserSteam } from "../src/wishlist.js";

const ID = "018d937f-0000-7000-8000-000000000001";

test("un jeu ajouté garde son titre, une jaquette https et un appid plausible", () => {
  assert.deepEqual(
    normaliserJeu({ title: "  Hades II ", coverUrl: "https://cdn.example/hades.jpg", steamAppid: 1145350 }),
    { title: "Hades II", coverUrl: "https://cdn.example/hades.jpg", steamAppid: 1145350 },
  );
});

test("sans titre, pas de jeu", () => {
  assert.equal(normaliserJeu({ title: "   " }), null);
  assert.equal(normaliserJeu(null), null);
});

test("une jaquette qui n'est pas en https, ou un appid farfelu, sont oubliés", () => {
  for (const coverUrl of ["http://x/y.jpg", "javascript:alert(1)", "https://x/\"><script>", 42]) {
    assert.equal(normaliserJeu({ title: "Jeu", coverUrl }).coverUrl, null, String(coverUrl));
  }
  for (const steamAppid of [0, -1, 1.5, "440", 2 ** 33]) {
    assert.equal(normaliserJeu({ title: "Jeu", steamAppid }).steamAppid, null, String(steamAppid));
  }
});

test("la copie Steam garde l'ordre de Steam, un jeu par appid", () => {
  const copie = normaliserSteam([
    { appId: 3, gameId: ID.toUpperCase(), title: "C", coverFallbackUrl: "https://a/c.jpg" },
    { appId: 1, gameId: "pas-un-id!", title: "A" },
    { appId: 3, gameId: ID, title: "C en double" },
    { appId: "2", title: "appid en texte" },
    null,
  ]);
  assert.deepEqual(copie, [
    { appId: 3, gameId: ID, title: "C", coverFallbackUrl: "https://a/c.jpg" },
    { appId: 1, gameId: "", title: "A", coverFallbackUrl: null },
  ]);
});

test("la copie Steam est bornée", () => {
  const enorme = Array.from({ length: MAX_STEAM + 50 }, (_, i) => ({ appId: i + 1, title: `J${i}` }));
  assert.equal(normaliserSteam(enorme).length, MAX_STEAM);
  assert.deepEqual(normaliserSteam("pas une liste"), []);
});
