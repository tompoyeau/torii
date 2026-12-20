/** La version web : ce qui n'existe pas dans l'application. */
export default {
  navigation: "Navigation principale",
  injoignable: "Le service ne répond pas pour l'instant. Réessaie dans une minute.",
  pasSurLeWeb: "Ça ne se fait que dans Torii sur ton PC.",
  connexionJeu: "Pour voir ce jeu et ses prix, connecte-toi ou crée ton compte gratuit avec ton adresse e-mail.",
  connexion: "Ta bibliothèque, ta wishlist et la Boutique, sur n'importe quel appareil. Entre ton adresse pour te connecter ou créer ton compte.",
  depuisLePc: "Les jeux de ta bibliothèque viennent de Torii sur ton PC.",
  telecharger: "Télécharger Torii",
  verrou:
    "Tant qu'aucun pseudo n'est choisi, aucun compte n'est créé. Fermer cette page maintenant annule l'inscription, sans rien laisser derrière.",
  // Sans compte, quand les visiteurs sont admis (`lib/mode.ts`) : la Boutique, et des invitations là où il en faut un.
  visiteur: {
    seConnecter: "Se connecter",
    compte: "Avec un compte gratuit, retrouve ta bibliothèque et ta wishlist sur tous tes appareils.",
    wishlist: "Connecte-toi pour garder les jeux qui te font envie et suivre leur prix.",
    bibliothequeTitre: "Ta bibliothèque est sur ton compte",
    bibliotheque: "Connecte-toi pour retrouver ici les jeux de ton PC, tous launchers réunis. La Boutique, elle, s'ouvre sans compte.",
    revendeurs: "Cette liste reste dans ce navigateur. Connecte-toi pour la retrouver sur tous tes appareils.",
  },
  refus: {
    tropDeRequetes: "Trop de demandes en ce moment. Réessaie dans une minute.",
    emailInvalide: "Cette adresse e-mail n'est pas valide.",
    adresseJetable: "Torii n'accepte pas les adresses jetables : le jour où elles disparaissent, le compte est perdu.",
    adresseBloquee: "Trop de codes faux pour cette adresse. Réessaie demain.",
    tropFrequent: "Un code vient d'être envoyé. Réessaie dans une minute.",
    tropDEnvois: "Trop de codes demandés. Réessaie dans une heure.",
    codesEpuises: "Trop de codes demandés depuis cette connexion aujourd'hui. Réessaie demain.",
    envoisEpuises: "Torii a envoyé tous ses codes pour aujourd'hui. Réessaie demain.",
    comptesEpuises: "Trop de comptes créés depuis cette connexion aujourd'hui. Réessaie demain.",
    envoiImpossible: "Impossible d'envoyer le code pour l'instant.",
    codeExpire: "Ce code n'est plus valable. Demandes-en un nouveau.",
    codeIncorrect: "Code incorrect.",
    tropDEssais: "Trop d'essais. Demande un nouveau code.",
  },
  captcha: {
    echec: "La vérification anti-robot n'a pas pu se charger.",
    reessayer: "Réessayer",
    refuse: "La vérification anti-robot n'a pas abouti. Réessaie.",
  },
  bibliotheque: {
    videTitre: "Ta bibliothèque n'est pas encore ici",
    videTexte: "Tes jeux viennent de Torii sur ton PC. Connecte-toi là-bas avec ce compte, puis active la synchronisation de la bibliothèque dans Paramètres → Réseau Torii. Ils apparaîtront ici.",
    versBoutique: "Aller à la Boutique",
    indisponible: "Ta bibliothèque n'a pas pu être chargée.",
  },
  reglages: {
    langueNavigateur: "Suivre le navigateur",
    regionNavigateur: "Suivre le navigateur ({pays})",
    revendeursLocaux: "Cette liste suit ton compte, sur tous tes appareils.",
    suppressionAide:
      "Ton compte, ton pseudo, tes amis, ta wishlist Torii et ta bibliothèque synchronisée disparaissent. Les jeux et les réglages de ton PC ne bougent pas.",
  },
  fiche: {
    voirPrix: "Voir les prix",
    sansTempsDeJeu: "Pour retrouver ici ton temps de jeu, active l'option dans Torii sur ton PC : Paramètres → Réseau Torii.",
  },
} as const;
