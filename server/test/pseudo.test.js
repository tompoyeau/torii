import assert from "node:assert/strict";
import { test } from "node:test";
import { clePseudo, pseudoParDefaut, texteAffichable, verifierPseudo } from "../src/pseudo.js";

const accepte = (p) => {
  const r = verifierPseudo(p);
  assert.equal(r.ok, true, `${p} devrait passer : ${r.message}`);
  return r;
};
const refuse = (p, code) => {
  const r = verifierPseudo(p);
  assert.equal(r.ok, false, `${p} devrait être refusé`);
  if (code) assert.equal(r.code, code, `${p} : ${r.code}`);
};

test("les pseudos ordinaires passent, nettoyés", () => {
  assert.equal(accepte("  Élodie   la_Rapide ").pseudo, "Élodie la_Rapide");
  for (const p of ["Tom", "xX_Sniper_Xx", "O'Brien", "Jean-Luc 42", "ゆうき", "김민준", "Дмитрий", "李小龍"]) accepte(p);
  // Des mots honnêtes qui contiennent un mot interdit ou réservé.
  for (const p of ["Badminton", "Scunthorpe", "Technique", "Supporter", "Tori", "Torino", "Constance", "Cassandra", "Peacock Fan"]) {
    accepte(p);
  }
});

test("longueur : 2 à 40 caractères, comptés comme on les voit", () => {
  refuse("A", "pseudo_longueur");
  refuse("a".repeat(41), "pseudo_longueur");
  accepte("é".repeat(40));
  refuse("--", "pseudo_longueur");
  refuse("   ", "pseudo_manquant");
  refuse(42, "pseudo_manquant");
});

test("ni emoji, ni invisibles, ni retournement ; un retour à la ligne devient une espace", () => {
  assert.equal(accepte("Tom\nBob").pseudo, "Tom Bob");
  const interdits = [
    "Tom \u{1F3AE}", // emoji
    "To​m", // espace de largeur nulle
    "Tom‮esrever", // retournement du sens d'écriture
    "Tom<script>",
    "Tom@home",
    "ㅤㅤㅤ", // remplissage coréen, invisible
    "Ź̂̃̄o", // accents empilés (« zalgo ») : NFC en fusionne un, il en reste trois
  ];
  for (const p of interdits) refuse(p, "pseudo_caracteres");
});

test("on ne mélange pas les alphabets (usurpation par sosies)", () => {
  refuse("Tоm", "pseudo_alphabets"); // « о » cyrillique entre deux lettres latines
  refuse("Nikos Αλέξης", "pseudo_alphabets");
  // Le latin va avec les écritures d'Asie de l'Est : aucune lettre ne s'y confond.
  accepte("Tom 東京");
  accepte("Kenji ゆうき");
});

test("noms de l'équipe réservés, même déguisés", () => {
  for (const p of ["Torii", "t0r11", "ToriiOfficiel", "Le_Torii", "Admin42", "Support", "Le Staff", "Modérateur Torii"]) {
    refuse(p, "pseudo_reserve");
  }
});

test("insultes refusées, même déguisées, sans refuser les mots honnêtes", () => {
  for (const p of ["Connard", "c0nnnnard", "GrosConnard", "FuckYou", "pute", "Le Con", "fdp 93"]) {
    refuse(p, "pseudo_refuse");
  }
});

test("la clé d'unicité ignore casse, accents et séparateurs", () => {
  assert.equal(clePseudo("Élodie_42"), clePseudo("elodie 42"));
  assert.equal(clePseudo("Jean-Luc"), "jeanluc");
  assert.notEqual(clePseudo("Tom1"), clePseudo("Tom2"));
});

test("le pseudo par défaut ne dit rien de l'adresse, et il est valable", () => {
  const p = pseudoParDefaut();
  assert.match(p, /^Joueur \d{6}$/);
  accepte(p);
});

test("texte montré aux amis : sans caractères invisibles, coupé sans casser un emoji", () => {
  assert.equal(texteAffichable("Elden‮ Ring​\n", 50), "Elden Ring");
  assert.equal(texteAffichable("ab\u{1F3AE}cd", 3), "ab\u{1F3AE}");
  assert.equal(texteAffichable(null, 10), "");
});
