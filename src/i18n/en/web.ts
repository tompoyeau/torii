import type { Forme } from "../index";
import type fr from "../fr/web";

const web: Forme<typeof fr> = {
  navigation: "Main navigation",
  injoignable: "The service isn't responding right now. Try again in a minute.",
  pasSurLeWeb: "This only works in Torii on your PC.",
  connexion: "Your library and the Store, on any device. Enter your email to sign in or create your account.",
  depuisLePc: "The games in your library come from Torii on your PC.",
  telecharger: "Download Torii",
  verrou:
    "No account is created until you choose a display name. Closing this page now cancels the sign-up and leaves nothing behind.",
  refus: {
    tropDeRequetes: "Too many requests right now. Try again in a minute.",
    emailInvalide: "This email address isn't valid.",
    adresseJetable: "Torii doesn't accept disposable addresses: once they're gone, so is the account.",
    adresseBloquee: "Too many wrong codes for this address. Try again tomorrow.",
    tropFrequent: "A code was just sent. Try again in a minute.",
    tropDEnvois: "Too many codes requested. Try again in an hour.",
    codesEpuises: "Too many codes requested from this connection today. Try again tomorrow.",
    envoisEpuises: "Torii has sent all its codes for today. Try again tomorrow.",
    comptesEpuises: "Too many accounts created from this connection today. Try again tomorrow.",
    envoiImpossible: "The code can't be sent right now.",
    codeExpire: "This code is no longer valid. Ask for a new one.",
    codeIncorrect: "Wrong code.",
    tropDEssais: "Too many attempts. Ask for a new code.",
  },
  captcha: {
    echec: "The anti-bot check couldn't load.",
    reessayer: "Try again",
    refuse: "The anti-bot check didn't go through. Try again.",
  },
  bibliotheque: {
    videTitre: "Your library isn't here yet",
    videTexte: "Your games come from Torii on your PC. Sign in there with this account, then turn on library sync in Settings → Torii Network. They'll show up here.",
    versBoutique: "Go to the Store",
    indisponible: "Your library couldn't be loaded.",
  },
  reglages: {
    langueNavigateur: "Follow the browser",
    regionNavigateur: "Follow the browser ({pays})",
    revendeursLocaux: "This list follows your account, on all your devices.",
    suppressionAide:
      "Your account, display name, friends, Torii wishlist and synced library are removed. The games and settings on your PC stay as they are.",
  },
  fiche: {
    voirPrix: "See prices",
    sansTempsDeJeu: "To see your playtime here, turn the option on in Torii on your PC: Settings → Torii network.",
  },
};
export default web;
