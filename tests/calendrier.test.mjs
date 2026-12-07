import assert from "node:assert/strict";
import { test } from "node:test";
import { calendrier } from "../src/lib/calendrier.ts";

// Le 7 décembre 2026, à midi (heure locale) : les colonnes se calculent en heure locale.
const MAINTENANT = new Date(2026, 11, 7, 12);
const unix = (annee, mois, jour) => Math.floor(new Date(annee, mois, jour, 12).getTime() / 1000);

const sorti = (annee, mois, jour) => ({ releaseDate: unix(annee, mois, jour), releaseDisplay: "date_full", releaseText: null, comingSoon: false });
const attendu = (annee, mois, jour, releaseDisplay = "date_full") => ({ releaseDate: unix(annee, mois, jour), releaseDisplay, releaseText: null, comingSoon: true });
const prochainement = { releaseDate: null, releaseDisplay: "text_comingsoon", releaseText: "Prochainement", comingSoon: true };

function ranger(jeux) {
  return calendrier(jeux, (j) => j.sortie, (j) => j.titre, MAINTENANT);
}
const cles = (c) => c.colonnes.map((col) => col.cle);
const titres = (col) => col.jeux.map((j) => j.jeu.titre);

test("de gauche à droite : sortis, aujourd'hui, attendus, puis ce qu'on ne sait pas dater", () => {
  const c = ranger([
    { titre: "Inconnu", sortie: null },
    { titre: "Bientôt", sortie: prochainement },
    { titre: "Mars", sortie: attendu(2027, 2, 12) },
    { titre: "Octobre", sortie: sorti(2026, 9, 3) },
  ]);
  assert.deepEqual(cles(c), [`sorti-${2026 * 12 + 9}`, `attendu-${2027 * 12 + 2}`, "prochainement", "inconnue"]);
  assert.equal(c.aujourdhui, 1);
  assert.equal(c.sortis, 1);
  assert.equal(c.aVenir, 2);
});

test("un trimestre ou une année ont leur colonne, après les mois qu'ils couvrent", () => {
  const c = ranger([
    { titre: "Année", sortie: attendu(2027, 0, 1, "date_year") },
    { titre: "T2", sortie: attendu(2027, 4, 1, "date_quarter") },
    { titre: "Juin", sortie: attendu(2027, 5, 30) },
    { titre: "Juillet", sortie: attendu(2027, 6, 1, "date_month") },
    { titre: "Décembre", sortie: attendu(2027, 11, 15) },
  ]);
  assert.deepEqual(
    c.colonnes.map((col) => titres(col)[0]),
    ["Juin", "T2", "Juillet", "Décembre", "Année"],
  );
  const t2 = c.colonnes[1];
  assert.equal(t2.genre, "trimestre");
  assert.equal(t2.periode, 2);
});

test("au-delà d'un an, les jeux sortis sont groupés par année", () => {
  const c = ranger([
    { titre: "Witcher 3", sortie: sorti(2015, 4, 18) },
    { titre: "Elden Ring", sortie: sorti(2022, 1, 25) },
    { titre: "Il y a onze mois", sortie: sorti(2026, 0, 10) },
    { titre: "Il y a douze mois", sortie: sorti(2025, 11, 20) },
  ]);
  assert.deepEqual(cles(c), ["passee-2015", "passee-2022", "passee-2025", `sorti-${2026 * 12}`]);
  assert.equal(c.aujourdhui, 4);
});

test("le mois en cours a deux colonnes : ce qui est déjà sorti, puis ce qui arrive", () => {
  const c = ranger([
    { titre: "Le 20", sortie: attendu(2026, 11, 20) },
    { titre: "Le 2", sortie: sorti(2026, 11, 2) },
  ]);
  assert.deepEqual(c.colonnes.map(titres), [["Le 2"], ["Le 20"]]);
  assert.equal(c.aujourdhui, 1);
});

test("un jeu en retard sur sa date annoncée reste attendu, juste après aujourd'hui", () => {
  const c = ranger([
    { titre: "En retard", sortie: attendu(2026, 8, 1) },
    { titre: "T3 dépassé", sortie: attendu(2026, 7, 1, "date_quarter") },
    { titre: "Janvier", sortie: attendu(2027, 0, 5) },
  ]);
  assert.deepEqual(c.colonnes.map((col) => titres(col)[0]), ["En retard", "T3 dépassé", "Janvier"]);
  assert.ok(c.colonnes.every((col) => !col.passe));
  assert.equal(c.colonnes[0].periode, 11);
});

test("dans une colonne : par date, puis par titre", () => {
  const c = ranger([
    { titre: "Zelda", sortie: attendu(2027, 1, 10) },
    { titre: "Alpha", sortie: attendu(2027, 1, 10) },
    { titre: "Premier", sortie: attendu(2027, 1, 2) },
  ]);
  assert.deepEqual(titres(c.colonnes[0]), ["Premier", "Alpha", "Zelda"]);
});

test("une wishlist sans jeu à venir met « aujourd'hui » au bout", () => {
  const c = ranger([{ titre: "Sorti", sortie: sorti(2026, 10, 1) }]);
  assert.equal(c.aujourdhui, 1);
  assert.equal(c.aVenir, 0);
});
