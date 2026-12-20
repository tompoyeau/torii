import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { cle, lienInstantGaming, lireLien } from "../src/instant_gaming.js";
import { contexte, installerReseau, repartirDeZero } from "./outils.js";

beforeEach(() => repartirDeZero());

// Fragment calqué sur la vraie recherche (« elden ring ») : un DLC PC, une version console, et le
// jeu de base PC, celui qu'on doit retenir. Mêmes cas que `metadata/instant_gaming.rs`.
const FRAGMENT = `
<article class="item">
  <a class="cover" href="https://www.instant-gaming.com/en/16007-buy-elden-ring-shadow-of-the-erdtree-edition-pc-steam/" title="buy ...">
  <div class="name"><span class="title" title="Elden Ring Shadow of the Erdtree Edition - PC (Steam)">x</span></div>
  <div class="discount">-21%</div><div class="price">31.49&nbsp;€</div>
</article>
<article class="item">
  <a class="cover" href="https://www.instant-gaming.com/en/19051-buy-elden-ring-tarnished-edition-switch-2/" title="buy ...">
  <div class="name"><span class="title" title="Elden Ring Tarnished Edition - Switch 2">x</span></div>
</article>
<article class="item">
  <a class="cover" href="https://www.instant-gaming.com/en/4824-buy-elden-ring-pc-steam/" title="buy ...">
  <div class="name"><span class="title" title="Elden Ring - PC (Steam)">x</span></div>
  <div class="discount">-14%</div><div class="price">51.39&nbsp;€</div>
</article>`;

test("retient l'édition PC du jeu de base, ni le DLC ni la console", () => {
  assert.equal(lireLien(FRAGMENT, cle("ELDEN RING")), "https://www.instant-gaming.com/en/4824-buy-elden-ring-pc-steam/");
  assert.equal(lireLien(FRAGMENT, cle("Halo Infinite")), null);
});

test("préfère PC (Steam), puis les autres éditions PC, puis les clés mixtes console et PC", () => {
  const carte = (id, titre) =>
    `<article class="item"><a class="cover" href="https://www.instant-gaming.com/en/${id}/"><span class="title" title="${titre}">x</span></article>`;
  const mixte = carte("22189-buy-hades-ii-xbox-series-x-s-pc-microsoft-store", "Hades II - Xbox Series X|S / PC (Microsoft Store)");
  const epic = carte("1-buy-hades-ii-pc-epic", "Hades II - PC (Epic Games)");
  const steam = carte("2-buy-hades-ii-pc-steam", "Hades II - PC (Steam)");
  assert.match(lireLien(mixte + epic + steam, "hadesii"), /2-buy-hades-ii-pc-steam/);
  assert.match(lireLien(mixte + epic, "hadesii"), /1-buy-hades-ii-pc-epic/);
  assert.match(lireLien(mixte, "hadesii"), /22189-buy-hades-ii-xbox/);
});

test("ne renvoie qu'une adresse : aucun prix ne sort d'ici (accord avec IsThereAnyDeal)", async () => {
  installerReseau(async (url) => (url.includes("/fr/rechercher/") ? new Response(FRAGMENT) : undefined));
  const resultat = await lienInstantGaming(contexte(), "Elden Ring", async () => null);
  assert.deepEqual(resultat, { lien: "https://www.instant-gaming.com/fr/4824-buy-elden-ring-pc-steam/" });
});

test("repli sur le nom Steam quand le comparateur nomme le jeu autrement", async () => {
  const { appels } = installerReseau(async (url) =>
    url.includes("q=Elden+Ring&") ? new Response(FRAGMENT) : new Response("<div></div>"),
  );
  const resultat = await lienInstantGaming(contexte({ langue: "en" }), "Elden Ring Standard", async () => "Elden Ring");
  assert.equal(resultat.lien, "https://www.instant-gaming.com/en/4824-buy-elden-ring-pc-steam/");
  assert.equal(appels.length, 2);
});

test("site en panne : null, pour ne pas mémoriser « pas sur Instant Gaming »", async () => {
  installerReseau(async () => new Response("panne", { status: 503 }));
  assert.equal(await lienInstantGaming(contexte(), "Elden Ring", async () => null), null);
});
