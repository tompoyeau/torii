/**
 * Torii — adresses e-mail jetables : les services connus qui en donnent une sans inscription.
 *
 * Un compte créé avec elles est perdu dès que la boîte disparaît (le code de connexion y arrive),
 * et c'est le moyen le plus simple d'en fabriquer à la chaîne.
 *
 * ⚠️ Cette liste ne sera jamais complète, et ce n'est pas elle qui protège le service : ce sont les
 * compteurs de `quotas.js`. Elle ne fait qu'écarter le plus courant.
 *
 * ⚠️ N'y mettre AUCUN service d'alias (SimpleLogin, addy.io, Firefox Relay, DuckDuckGo, « Masquer
 * mon adresse » d'Apple…) : ceux-là mènent à une vraie boîte, choisie par quelqu'un de prudent.
 */
const DOMAINES = new Set(
  `
  0-mail.com 10minutemail.com 10minutemail.net 10minutemail.org 10minemail.com 20minutemail.com
  anonbox.net burnermail.io byom.de cool.fr.nf courriel.fr.nf crazymailing.com
  deadaddress.com discard.email discardmail.com discardmail.de disposablemail.com dispostable.com
  dropmail.me emailfake.com emailondeck.com emailtemporaire.fr fake-mail.net fakeinbox.com
  fakemail.net fakemailgenerator.com getairmail.com getnada.com grr.la guerrillamail.biz
  guerrillamail.com guerrillamail.de guerrillamail.info guerrillamail.net guerrillamail.org
  guerrillamailblock.com harakirimail.com inboxbear.com inboxkitten.com incognitomail.com
  incognitomail.org jetable.com jetable.fr.nf jetable.net jetable.org kasmail.com luxusmail.org
  mail-temp.com mail-temporaire.com mail-temporaire.fr mailcatch.com maildrop.cc mailexpire.com
  mailinator.com mailinator.net mailinator.org mailinator2.com mailnesia.com mailnull.com
  mailpoof.com mailsac.com mailtemp.info mega.zik.dj minutemail.com mintemail.com moakt.cc
  moakt.com moakt.ws mohmal.com mohmal.in moncourrier.fr.nf monemail.fr.nf monmail.fr.nf mt2015.com
  mytemp.email mytrashmail.com nada.email nospam.ze.tc notmailinator.com nomail.xl.cx
  owlymail.com pokemail.net sharklasers.com sogetthis.com spam4.me spambog.com spambox.us
  spamex.com spamfree24.org spamgourmet.com speed.1s.fr spoofmail.de temp-mail.com temp-mail.io
  temp-mail.org temp-mail.ru tempail.com tempemail.co tempinbox.com tempmail.com tempmail.de
  tempmail.dev tempmail.io tempmail.net tempmail.plus tempmailaddress.com tempmailo.com tempr.email
  temporary-mail.net throwam.com throwawaymail.com tmail.ws tmailor.com tmpmail.net tmpmail.org
  trash-mail.com trashmail.com trashmail.de trashmail.io trashmail.me trashmail.net trashmail.ws
  wegwerfmail.de wegwerfmail.net wegwerfmail.org yopmail.com yopmail.fr yopmail.net
  `
    .split(/\s+/)
    .filter(Boolean),
);

/** L'adresse (déjà normalisée) est-elle chez un service jetable connu, sous-domaines compris ? */
export function adresseJetable(email) {
  const morceaux = email.slice(email.lastIndexOf("@") + 1).split(".");
  for (let i = 0; i < morceaux.length - 1; i++) {
    if (DOMAINES.has(morceaux.slice(i).join("."))) return true;
  }
  return false;
}
