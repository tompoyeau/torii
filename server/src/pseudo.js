/**
 * Torii — ce qu'un pseudo a le droit d'être.
 *
 * Un pseudo est le seul texte libre qu'un compte montre aux AUTRES : il s'affiche chez les
 * amis, dans les suggestions, dans les demandes reçues. Ce module en est la seule porte
 * d'entrée (inscription, changement de profil, compte créé par un ancien client).
 *
 * 🔑 LISTE BLANCHE, PAS LISTE NOIRE. On n'énumère pas les caractères dangereux (invisibles,
 * inversion du sens d'écriture, retours à la ligne, emoji, ...) : on dit ce qui est permis
 * — des lettres, des chiffres, une espace et `- _ . '` — et tout le reste est refusé. Une
 * nouveauté d'Unicode ne passe donc pas d'elle-même.
 *
 * Trois formes d'un même pseudo :
 *   * le pseudo, tel qu'affiché (normalisé NFC, espaces resserrées) ;
 *   * sa **clé** (`clePseudo`), qui fait l'unicité : sans casse, sans accents, sans
 *     séparateurs. « Élodie_42 » et « elodie 42 » sont le même pseudo ;
 *   * son **squelette** (`squelette`), la clé dont les chiffres qui imitent des lettres sont
 *     remplacés (« t0r11 » → « torii ») : c'est lui qu'on compare aux noms réservés et aux
 *     insultes, pour qu'une graphie déguisée ne passe pas.
 *
 * ⚠️ Le filtre d'insultes est une liste : il arrête l'évident, pas l'ingénieux. Il ne doit
 * surtout pas refuser des noms honnêtes (« Scunthorpe », « Badminton », « Technique ») :
 * les mots courts ou ambigus ne sont cherchés que comme MOT ENTIER du pseudo.
 */

import { uniforme } from "./lib.js";

export const PSEUDO_MIN = 2;
export const PSEUDO_MAX = 40;

/** Délai entre deux changements de pseudo. Le tout premier est libre (cf. `auth.js`). */
export const DELAI_CHANGEMENT = 30 * 24 * 3600;

/** Ce qu'un pseudo peut contenir : lettres (et leurs accents combinés), chiffres, séparateurs. */
const PERMIS = /^[\p{L}\p{M}\p{Nd} \-_.']+$/u;
const SEPARATEURS = /[ \-_.']/gu;

/**
 * Lettres qui ne s'affichent pas : les « remplissages » coréens. Ce sont des lettres pour
 * Unicode (`\p{Lo}`), donc la liste blanche les laisserait passer, et un pseudo fait
 * uniquement d'elles paraît vide.
 */
const LETTRES_INVISIBLES = /[ᅟᅠㅤﾠ]/u;

/** Plus de deux accents empilés sur une lettre : le texte « zalgo » qui déborde de sa ligne. */
const ACCENTS_EMPILES = /\p{M}{3,}/u;

/**
 * Familles d'écriture. 🔑 Un pseudo n'en mélange pas deux : un « а » cyrillique est le
 * sosie parfait d'un « a » latin, et c'est ainsi qu'on usurpe un pseudo existant sans que
 * l'œil voie la différence. Le japonais et le coréen mêlent légitimement plusieurs écritures :
 * ils comptent pour une seule famille chacun.
 */
const FAMILLES = [
  { nom: "latin", motif: /\p{Script=Latin}/u },
  { nom: "grec", motif: /\p{Script=Greek}/u },
  { nom: "cyrillique", motif: /\p{Script=Cyrillic}/u },
  { nom: "arabe", motif: /\p{Script=Arabic}/u },
  { nom: "hebreu", motif: /\p{Script=Hebrew}/u },
  { nom: "japonais", motif: /[\p{Script=Hiragana}\p{Script=Katakana}]/u },
  { nom: "coreen", motif: /\p{Script=Hangul}/u },
  { nom: "han", motif: /\p{Script=Han}/u },
];

function famillesDe(pseudo) {
  const vues = new Set();
  for (const c of pseudo) {
    if (!/\p{L}/u.test(c)) continue;
    const famille = FAMILLES.find((f) => f.motif.test(c));
    vues.add(famille ? famille.nom : "autre");
  }
  // Les idéogrammes vont avec les kana (japonais) comme avec le hangul (coréen).
  if (vues.has("han") && (vues.has("japonais") || vues.has("coreen"))) vues.delete("han");
  // Le latin se marie avec ces écritures-là (« Tom 東京 ») : aucune de leurs lettres ne se
  // confond avec une lettre latine. C'est la règle « très restrictive » d'Unicode (UTS #39).
  const CJK = ["han", "japonais", "coreen"];
  if (vues.has("latin") && [...vues].some((v) => CJK.includes(v)) && [...vues].every((v) => v === "latin" || CJK.includes(v))) {
    vues.delete("latin");
  }
  return vues;
}

/** Clé d'unicité : sans casse, sans accents, sans séparateurs. */
export function clePseudo(pseudo) {
  return String(pseudo)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(SEPARATEURS, "");
}

/** Chiffres qui se lisent comme des lettres. */
const IMITATIONS = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };

/**
 * La clé, chiffres déguisés remplacés (« t0r11 » → « torii »). Avec `resserrer`, les
 * lettres répétées sont aussi ramenées à une seule (« connnnard » → « conard ») — pour les
 * insultes seulement : appliqué aux noms réservés, « torii » deviendrait « tori » et
 * refuserait « Tori » ou « Torino ».
 */
export function squelette(texte, resserrer = false) {
  const sq = clePseudo(texte).replace(/[0-9]/g, (c) => IMITATIONS[c] ?? c);
  return resserrer ? sq.replace(/(.)\1+/gu, "$1") : sq;
}

/** Les mots du pseudo : coupés aux séparateurs, aux changements lettres/chiffres et de casse. */
function mots(pseudo) {
  return pseudo
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{L})(?=\p{Nd})|(\p{Nd})(?=\p{L})/gu, "$1$2 ")
    .split(SEPARATEURS)
    .filter(Boolean);
}

/**
 * Noms qui feraient passer un compte pour l'équipe de Torii.
 *
 * `BORD` : refusés en tête, en fin de pseudo et comme mot entier (« ToriiOfficiel »,
 * « Le_Admin »). `MOT` : refusés seulement comme mot entier — en tête, « support » ou
 * « system » refuseraient « Supporter » ou « SystemOfADown ».
 */
const RESERVES_BORD = ["torii", "admin", "administrateur", "administrator", "moderateur", "moderator"].map(
  (r) => squelette(r),
);
const RESERVES_MOT = ["modo", "support", "staff", "officiel", "official", "systeme", "system", "root", "sysop"].map(
  (r) => squelette(r),
);

/**
 * Insultes cherchées PARTOUT dans le pseudo : assez longues et assez univoques pour ne pas
 * se cacher dans un mot honnête.
 */
const INSULTES_PARTOUT = [
  "connard", "connasse", "salope", "salopard", "encule", "enculer", "batard", "putain",
  "merde", "couille", "tamere", "filsdepute", "pedophile", "pedophil",
  "fuck", "bitch", "nigger", "nigga", "faggot", "whore", "asshole", "pussy",
  "hitler", "slut", "rapist", "retarded",
].map((i) => squelette(i, true));

/** Insultes courtes ou ambiguës : refusées seulement comme mot entier du pseudo. */
const INSULTES_MOT = [
  "pute", "putes", "nique", "negre", "nazi", "pd", "fdp", "ntm", "tg", "con", "cul",
  "salaud", "pedale", "tapette", "gouine", "cunt", "dick", "cock", "rape", "kys", "kkk",
  "shit", "porn", "porno", "sex", "fag", "tranny",
].map((i) => squelette(i, true));

function contientReserve(pseudo, motsDuPseudo) {
  const sq = squelette(pseudo);
  const m = motsDuPseudo.map((x) => squelette(x));
  return (
    RESERVES_BORD.some((r) => sq.startsWith(r) || sq.endsWith(r) || m.includes(r)) ||
    RESERVES_MOT.some((r) => m.includes(r))
  );
}

function contientInsulte(pseudo, motsDuPseudo) {
  const sq = squelette(pseudo, true);
  const m = motsDuPseudo.map((x) => squelette(x, true));
  return INSULTES_PARTOUT.some((i) => sq.includes(i)) || INSULTES_MOT.some((i) => m.includes(i));
}

const refus = (code, message) => ({ ok: false, code, message });

/**
 * Vérifie un pseudo proposé. Renvoie `{ ok: true, pseudo, cle }`, ou `{ ok: false, code,
 * message }` avec un message à afficher tel quel (et que l'application traduit, cf.
 * `message_serveur` dans `src-tauri/src/social.rs`).
 *
 * 🔑 On REFUSE, on ne corrige pas en silence : retirer un caractère interdit donnerait un
 * pseudo que la personne n'a pas choisi, et qu'elle découvrirait chez ses amis.
 */
export function verifierPseudo(brut) {
  if (typeof brut !== "string") return refus("pseudo_manquant", "Choisis un pseudo.");
  const pseudo = brut.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (!pseudo) return refus("pseudo_manquant", "Choisis un pseudo.");

  const longueur = [...pseudo].length;
  if (longueur < PSEUDO_MIN || longueur > PSEUDO_MAX) {
    return refus("pseudo_longueur", "Un pseudo compte de 2 à 40 caractères.");
  }
  if (!PERMIS.test(pseudo) || LETTRES_INVISIBLES.test(pseudo) || ACCENTS_EMPILES.test(pseudo)) {
    return refus(
      "pseudo_caracteres",
      "Un pseudo n'a que des lettres, des chiffres, des espaces et - _ . ' (pas d'emoji).",
    );
  }
  const cle = clePseudo(pseudo);
  if ([...cle].length < PSEUDO_MIN) {
    return refus("pseudo_longueur", "Un pseudo compte au moins 2 lettres ou chiffres.");
  }
  if (famillesDe(pseudo).size > 1) {
    return refus("pseudo_alphabets", "Un pseudo ne mélange pas les alphabets (latin, cyrillique, grec...).");
  }

  const motsDuPseudo = mots(pseudo);
  if (contientReserve(pseudo, motsDuPseudo)) {
    return refus("pseudo_reserve", "Ce pseudo est réservé : il ferait passer ton compte pour l'équipe de Torii.");
  }
  if (contientInsulte(pseudo, motsDuPseudo)) {
    return refus("pseudo_refuse", "Ce pseudo n'est pas accepté. Choisis-en un autre.");
  }
  return { ok: true, pseudo, cle };
}

/**
 * Pseudo donné d'office aux comptes créés par les anciennes versions de Torii, qui ne
 * demandent pas de pseudo à l'inscription.
 *
 * 🔑 Il était tiré de l'adresse e-mail (`tom.dupont@...` → `tom.dupont`) : les amis de la
 * personne voyaient ainsi le début de son adresse. Un nom neutre à la place, que le premier
 * changement, libre, remplace.
 */
export function pseudoParDefaut() {
  return `Joueur ${String(uniforme(1_000_000)).padStart(6, "0")}`;
}

/**
 * Texte libre montré à d'autres comptes (titre du jeu en cours dans la présence, ...) :
 * borné, sans caractères de contrôle ni de mise en forme invisibles. Ceux-là servent à
 * retourner le texte (U+202E), à le rendre vide ou à casser l'affichage de la liste d'amis.
 *
 * Contrairement au pseudo, on nettoie au lieu de refuser : ce texte vient d'un fichier
 * de jeu, pas d'une saisie, et un titre nettoyé reste le bon titre.
 */
export function texteAffichable(valeur, max) {
  if (typeof valeur !== "string") return "";
  const propre = valeur
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  // Coupé par caractère, pas par unité UTF-16 : `slice` peut couper un emoji en deux et
  // laisser une moitié invalide.
  return [...propre].slice(0, max).join("");
}
