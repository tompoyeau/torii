import assert from "node:assert/strict";
import { test } from "node:test";
import { cheminJeu, lienJeu, lireChemin, titreLisible } from "../src/lib/adresses.ts";

const ID = "018d937f-2997-7131-b8b9-7c8af4825fa8";

test("le titre se lit dans l'adresse", () => {
  assert.equal(titreLisible("Pokémon™ : Épée & Bouclier"), "pokemon-epee-bouclier");
  assert.equal(titreLisible("Baldur's Gate 3"), "baldurs-gate-3");
  assert.equal(titreLisible("原神"), "");
  assert.ok(!/^-|-$/.test(titreLisible(`${"a".repeat(59)} b`)));
});

test("une adresse ramène au jeu qui l'a faite, avec ou sans Steam", () => {
  const steam = { gameId: ID, appId: 1091500, title: "Cyberpunk 2077" };
  assert.equal(lienJeu(steam), "https://app.torii-app.fr/jeu/1091500/cyberpunk-2077");
  assert.deepEqual(lireChemin(cheminJeu(steam)), { appId: 1091500, titre: "cyberpunk 2077" });
  assert.deepEqual(lireChemin(cheminJeu({ gameId: ID, appId: null, title: "Alan Wake 2" })), { gameId: ID });
  assert.deepEqual(lireChemin(cheminJeu({ gameId: ID, appId: 5, title: "原神" })), { appId: 5, titre: "" });
});

test("une autre adresse ne désigne aucun jeu", () => {
  for (const chemin of ["/", "/jeu", "/jeu/", "/jeu/abc", "/jeu/0", "/jeu/1/a/b", "/jeu/../x", `/autre/${ID}`]) {
    assert.equal(lireChemin(chemin), null, chemin);
  }
});
