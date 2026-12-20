export type PlatformId =
  | "steam"
  | "epic"
  | "gog"
  | "riot"
  | "ubisoft"
  | "ea"
  | "battlenet"
  /** Microsoft Store et Game Pass : jeux installés sur le PC, et déjà joués sur le compte Xbox. */
  | "xbox"
  | "manual"
  /** Jeu repéré hors launcher par le surveillant de process (Genshin, Dofus, Game Pass…). */
  | "detected";

export interface Platform {
  id: PlatformId;
  name: string;
  /** CSS custom property that holds the brand color, e.g. "var(--steam)" */
  color: string;
}

/** Données brutes renvoyées par la commande Rust `scan_library` (camelCase). */
export interface GameDto {
  id: string;
  title: string;
  platform: PlatformId;
  installed: boolean;
  owned?: boolean;
  familyShared?: boolean;
  /** SteamIDs des membres de la famille qui possèdent ce jeu (nb de copies). */
  familyOwners?: string[];
  playtimeMinutes?: number | null;
  sizeGb: number;
  installDir?: string | null;
  coverUrl?: string | null;
  heroUrl?: string | null;
  launchTarget: string;
  /** Arguments passés à la cible d'un jeu hors launcher. */
  launchArgs?: string | null;
  lastPlayed?: number | null;
  genre?: string | null;
  description?: string | null;
  developer?: string | null;
  year?: number | null;
  screenshots?: string[];
  hidden?: boolean;
  favorite?: boolean;
}

/**
 * Ce que Torii déduit d'un fichier choisi ou déposé dans « Ajouter un jeu » (commande Rust
 * `inspect_game_target`) : pour un raccourci, la vraie cible et ses arguments.
 */
export interface TargetInspection {
  /** Titre proposé ; vide quand rien ne permet de le deviner (une adresse). */
  title: string;
  launchTarget: string;
  launchArgs?: string | null;
  /** Dossier du jeu, quand il peut être désigné sans risque pour le suivi de session. */
  installDir?: string | null;
}

/** Une fiche proposée à l'ajout d'un jeu (commande Rust `search_game_sheets`). */
export interface GameSheet {
  name: string;
  /** Le titre cherché est exactement le nom de la fiche, ou l'un de ses alias. */
  exact: boolean;
  /** Le titre cherché est contenu dans ce nom (ou l'inverse). */
  proche: boolean;
  genre?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  heroUrl?: string | null;
  developer?: string | null;
  year?: number | null;
  screenshots?: string[];
  igdbId?: number | null;
}

/** Métadonnées enrichies d'un jeu (commande Rust `enrich_game`, camelCase). */
export interface GameMeta {
  name?: string | null;
  genre?: string | null;
  description?: string | null;
  developer?: string | null;
  year?: number | null;
  coverUrl?: string | null;
  heroUrl?: string | null;
  screenshots?: string[];
  appType?: string | null;
  sizeGb?: number | null;
  /** Métadonnées issues d'une source interrogée **en français** et identifiée de façon
      certaine (appid Steam, id produit GOG). Autorise le remplacement de la description
      d'IGDB, qui n'existe qu'en anglais. */
  localized?: boolean;
}

/** État des connexions de comptes (commande Rust `get_settings`). */
export interface Settings {
  steamConnected: boolean;
  steamId?: string | null;
  gogConnected: boolean;
  epicConnected: boolean;
  eaConnected: boolean;
  battlenetConnected: boolean;
  xboxConnected: boolean;
}

/** Une provenance jouable d'un jeu (une plateforme où il est possédé). */
export interface GameSource {
  /** Id du jeu sur ce launcher (« steam:359550 »), pour l'enrichir par cette source. */
  id?: string;
  platform: PlatformId;
  launchTarget?: string;
  launchArgs?: string;
  installed: boolean;
}

export interface Game {
  id: string;
  title: string;
  platform: PlatformId;
  /** Dégradé CSS servant de jaquette de secours (toujours présent). */
  cover: string;
  /** Vraie jaquette portrait (Steam CDN, fichier local…) si disponible. */
  coverUrl?: string;
  /**
   * Jaquette telle qu'elle est stockée (URL web ou chemin sur le disque), avant
   * conversion en URL affichable par la webview. Sert à ré-éditer un jeu manuel sans
   * lui coller l'URL `asset://` de rendu dans le formulaire.
   */
  coverSource?: string;
  /** Visuel paysage (hero, bannière de la fiche) si disponible. */
  heroUrl?: string;
  /**
   * Visuels d'IGDB, gardés en réserve quand le launcher a déjà fourni les siens.
   *
   * 🔑 Une adresse fournie par le launcher n'est pas une image garantie : celle que
   * Steam donne pour un jeu tout juste sorti peut répondre 404. Sans cette réserve, le
   * visuel d'IGDB — pourtant disponible — était jeté à la fusion et la carte tombait
   * directement sur le dégradé.
   */
  coverAlt?: string;
  heroAlt?: string;
  /** Captures d'écran (fournisseur en ligne). */
  screenshots?: string[];
  installed: boolean;
  /** Présent dans la bibliothèque du compte (installé ou non). */
  owned?: boolean;
  /** Accessible via le partage familial Steam (possédé par un proche). */
  familyShared?: boolean;
  /** On n'y a accès que par Xbox, sans l'avoir dit acheté : Game Pass, ou achat qu'on ignore. */
  xboxAccess?: boolean;
  /** L'utilisateur a dit avoir acheté la copie Xbox. */
  xboxPurchased?: boolean;
  /** SteamIDs des membres de la famille qui possèdent ce jeu (nb de copies). */
  familyOwners?: string[];
  favorite: boolean;
  recent: boolean;
  /** Cible de lancement transmise à Rust (appid, URI, exe…). */
  launchTarget?: string;
  /** Arguments passés à la cible d'un jeu hors launcher (`-windowed`, une ROM…). */
  launchArgs?: string;
  installDir?: string;
  // Métadonnées enrichies — optionnelles (absentes d'un simple scan local).
  sizeGb?: number;
  hoursPlayed?: number;
  /** Dernière session (affichage relatif, ex. « il y a 2 h »). */
  lastPlayed?: string;
  /** Dernière session en horodatage Unix (secondes) — pour le tri. */
  lastPlayedAt?: number;
  developer?: string;
  year?: number;
  genre?: string;
  /**
   * Catégories du jeu : ses tags Steam (ceux de sa version Steam pour un jeu acheté
   * ailleurs, déduits d'IGDB pour un jeu absent de Steam), dans la langue de
   * l'interface, du plus voté au moins voté. Alimente le filtre « Catégories ».
   */
  tags?: string[];
  description?: string;
  /**
   * D'où vient la description : `locale`, une source sûre interrogée dans la langue de
   * l'interface (Steam, GOG, Epic) ; `igdb`, l'anglais d'IGDB. Absent : inconnu.
   */
  descriptionSource?: "locale" | "igdb";
  achievements?: { unlocked: number; total: number };
  /** Masqué par l'utilisateur (liste d'exclusion). */
  hidden?: boolean;
  /** Provenances jouables si le jeu est possédé sur plusieurs plateformes
   * (doublons fusionnés). Absent/1 élément = jeu mono-plateforme. */
  sources?: GameSource[];
}

export type LibraryFilter =
  | "all"
  | "mine"
  | "family"
  | "recent"
  | "favorite"
  | "installed"
  | "hidden"
  // Ajout manuel et detection automatique reunis : deux plateformes, une seule
  // categorie dans le menu Plateforme (cf. `HORS_LAUNCHER`).
  | "horsLauncher"
  | PlatformId;

// --- Boutique (découverte de jeux à acheter : Steam + comparateur ITAD) --------

/** Un jeu de la vitrine ou des résultats de recherche (carte de grille). */
export interface StoreItem {
  /** Identifiant ITAD du jeu (UUID ; clé de la fiche produit). */
  gameId: string;
  title: string;
  /** Jaquette (ITAD boxart) si disponible, sinon dégradé côté front. */
  coverUrl?: string | null;
  /** Prix actuel le plus bas, dans la devise `currency`. */
  price: number;
  /** Prix normal (hors promo) ; == price si inconnu. */
  normalPrice: number;
  /**
   * Devise des montants (`EUR`, `USD`…), renvoyée par Rust avec eux. À passer à
   * `formatPrix` : jamais supposée côté interface. Absente des données fictives.
   */
  currency?: string;
  /** Remise en % entier (0 = pas de promo / inconnu). */
  savings: number;
  /** Boutique de la meilleure offre (vide si non résolu). */
  storeName: string;
  /** Lien d'achat direct. */
  buyUrl: string;
  /** Bannière paysage (600×344) : carrousels de l'accueil. */
  bannerUrl?: string | null;
  /** L'offre touche le plus bas historique du jeu (avec une vraie remise). */
  record?: boolean;
  /** Fin annoncée de l'offre (ISO 8601), si le vendeur la donne. */
  expiry?: string | null;
  /**
   * Heure du relevé (Unix, secondes) d'un prix de secours : le comparateur n'a pas répondu, c'est
   * le dernier prix connu. Absent ou `null` pour un prix du moment.
   */
  releve?: number | null;
}

/**
 * Une carte de la grille « Toutes les offres » : une offre, ou un résultat de recherche.
 *
 * 🔑 La recherche garde les jeux SANS OFFRE (prix `null`) : c'est le cas de tout jeu pas encore
 * sorti, qu'on doit pouvoir trouver pour le mettre en wishlist. Les autres listes (vitrine,
 * jeux offerts) n'en contiennent jamais, d'où `StoreItem` à part.
 */
export type StoreGridItem = Omit<StoreItem, "price" | "normalPrice"> & {
  price: number | null;
  normalPrice: number | null;
  /** Sortie annoncée d'un jeu sans offre PAS ENCORE SORTI (recherche seulement). */
  sortie?: Sortie | null;
};

/** Un abonnement où se trouve un jeu (Game Pass, EA Play…), selon le comparateur (`store_abonnements`). */
export interface Abonnement {
  id: number;
  name: string;
  /** Date (ISO 8601) à laquelle le jeu quitte l'abonnement, si elle est annoncée. */
  leaving?: string | null;
}

/** Une formule du Game Pass, du palier le plus bas au plus haut, puis l'offre PC à part. */
export type FormuleGamePass = "essential" | "premium" | "ultimate" | "pc";

/** Ce que le Game Pass a d'un jeu, selon Microsoft. */
export interface JeuGamePass {
  formules: string[];
  /** Le produit que le PC Game Pass donne : sa page de l'appli Xbox permet de l'installer. */
  produitPc: string | null;
}

/** Un jeu du catalogue du PC Game Pass. */
export interface JeuCatalogue {
  /** Identifiant de produit : sa page de l'appli Xbox permet de l'installer. */
  id: string;
  titre: string;
  /** Titre sans l'édition, pour le reconnaître ailleurs. */
  titreCourt: string;
  studio: string | null;
  jaquette: string | null;
  /** Son identifiant dans la bibliothèque, une fois installé : `xbox:<paquet>`. */
  paquet: string | null;
}

/** Les sélections de Microsoft : des identifiants de produit, dans son ordre. */
export interface SelectionsGamePass {
  ajouts: string[];
  departs: string[];
  populaires: string[];
}

/** Le catalogue du PC Game Pass : tous les produits, et les fiches déjà connues. */
export interface CatalogueGamePass extends SelectionsGamePass {
  tous: string[];
  jeux: JeuCatalogue[];
}

/** La sortie d'un jeu selon Steam, à la précision que l'éditeur a donnée. */
export interface Sortie {
  /** Date de sortie, Unix en secondes. */
  releaseDate?: number | null;
  /** Précision de la date : `date_full`, `date_month`, `date_quarter`, `date_year`, `text_comingsoon`. */
  releaseDisplay: string;
  /** Texte libre de l'éditeur (« Prochainement »), déjà traduit par Steam. */
  releaseText?: string | null;
  comingSoon: boolean;
}

/** Rayons de l'accueil chargés à la demande (`store_shelf`). */
export type StoreShelfKind = "topSellers" | "newReleases" | "upcoming" | "genre" | "freeToPlay";

/** Un tag Steam du menu « Catégories » de la Boutique (`store_tags`). */
export interface StoreTag {
  id: number;
  nom: string;
}

/** Ordre des résultats d'une recherche par catégories (`store_browse`). */
export type StoreBrowseSort = "topSellers" | "rating" | "trending";

/** Une page de jeux qui ont toutes les catégories demandées (`store_browse`). */
export interface StoreBrowse {
  /** Nombre total de jeux trouvés par Steam. */
  total: number;
  jeux: StoreShelfItem[];
}

/**
 * Un jeu d'un rayon de l'accueil : choisi et décrit par Steam (visuels, tags, avis,
 * sortie, dans la langue et le pays de la région), tarifé par le comparateur.
 */
export interface StoreShelfItem {
  appId: number;
  /** Identifiant ITAD (fiche produit) ; vide si le comparateur ne connaît pas le jeu. */
  gameId: string;
  title: string;
  capsuleUrl?: string | null;
  headerUrl?: string | null;
  heroUrl?: string | null;
  description?: string | null;
  tags: string[];
  /** Appréciation Steam de 1 à 9 ; 0 = pas encore d'avis. */
  reviewScore: number;
  reviewPercent?: number | null;
  reviewCount: number;
  /** Date de sortie, Unix en secondes. */
  releaseDate?: number | null;
  /** Précision de la date : `date_full`, `date_month`, `date_quarter`, `date_year`, `text_comingsoon`. */
  releaseDisplay: string;
  /** Texte libre de l'éditeur (« Prochainement »), déjà traduit par Steam. */
  releaseText?: string | null;
  comingSoon: boolean;
  isFree: boolean;
  /** Le jeu a une démo gratuite sur Steam. */
  hasDemo: boolean;
  /** Meilleure offre actuelle ; absente si aucune boutique ne le vend. */
  price?: number | null;
  normalPrice?: number | null;
  currency?: string;
  savings: number;
  storeName: string;
  buyUrl: string;
  historyLow?: number | null;
  record: boolean;
  expiry?: string | null;
  /** Heure du relevé d'un prix de secours (voir `StoreItem.releve`). */
  releve?: number | null;
}

/** Ce que l'accueil de la Boutique affiche d'emblée (`store_home`). */
export interface StoreHome {
  featured: StoreShelfItem[];
  topSellers: StoreShelfItem[];
  /** Vitrine du comparateur (tendances) : « Promos du moment ». */
  deals: StoreItem[];
  giveaways: StoreItem[];
}

/** Suggestion d'autocomplétion de la barre de recherche (titre + jaquette). */
export interface StoreSuggestion {
  gameId: string;
  title: string;
  coverUrl?: string | null;
}

/** Une offre d'une boutique (ligne du comparatif de la fiche produit). */
export interface StorePrice {
  storeName: string;
  price: number;
  retailPrice: number;
  /**
   * Devise des montants (`EUR`, `USD`…), renvoyée par Rust avec eux. À passer à
   * `formatPrix` : jamais supposée côté interface. Absente des données fictives.
   */
  currency?: string;
  savings: number;
  /** Lien d'achat direct vers la boutique. */
  buyUrl: string;
  /** false = en rupture de stock (Instant Gaming). Absent/undefined = disponible. */
  available?: boolean;
  /** Plateformes d'activation selon le comparateur (`Steam`, `GOG`, `Drm Free`…). */
  drm?: string[];
  /** Fin annoncée de l'offre (ISO 8601). */
  expiry?: string | null;
  /** Code promo à saisir chez le vendeur. */
  voucher?: string | null;
}

/** Une note critique ou communautaire (Steam, Metascore, OpenCritic). */
export interface StoreReview {
  source: string;
  score: number;
  count: number;
  url?: string | null;
}

/** Bloc sûr de la description complète Steam (jamais de HTML). */
export interface StoreBloc {
  /** `p`, `h`, `li`, `img` ou `video`. */
  genre: string;
  texte: string;
  url?: string | null;
  affiche?: string | null;
}

/** Une bande-annonce Steam (`metadata/fiche.rs::BandeAnnonce`). */
export interface StoreTrailer {
  nom: string;
  affiche?: string | null;
  /** Flux HLS : vidéo complète avec le son. */
  hls?: string | null;
  /** Aperçu de quelques secondes, muet. */
  mp4?: string | null;
  webm?: string | null;
}

/** Ce que Steam ajoute à la fiche produit (`metadata/fiche.rs`). */
export interface StoreSteamSheet {
  reviewScore: number;
  reviewPercent?: number | null;
  reviewCount: number;
  tags: string[];
  tagIds: number[];
  /** Tags cliquables : ouvrent la Boutique filtrée sur cette catégorie. */
  etiquettes: StoreTag[];
  captures: { mini: string; grande: string }[];
  /** Bandes-annonces : flux HLS avec le son, et aperçu muet (mp4/webm) en repli. */
  bandesAnnonces: StoreTrailer[];
  /** Langues prises en charge ; `code` = étiquette BCP 47. */
  langues: { code: string; voix: boolean; sousTitres: boolean }[];
  classification?: { systeme: string; note: string; descripteurs: string[] } | null;
  /** Fonctionnalités Steam, libellés déjà traduits par Steam. */
  categories: { id: number; libelle: string }[];
  succes?: number | null;
  configuration?: {
    minimale: { libelle: string; valeur: string }[];
    recommandee: { libelle: string; valeur: string }[];
    notes: string[];
  } | null;
  /** Tous les contenus additionnels (les fiches les feuillettent par pages de 5). */
  dlc: number[];
  site?: string | null;
  metacritic?: number | null;
  metacriticUrl?: string | null;
  /** Le résumé de la page Steam, en texte simple. */
  resume?: string | null;
  description: StoreBloc[];
  /** Démos gratuites du jeu sur Steam (appids). */
  demos: number[];
  /** Pour une démo : le jeu complet qu'elle fait essayer. */
  jeuComplet?: { appId: number; titre: string } | null;
  /** Sortie annoncée, pour un jeu PAS ENCORE SORTI seulement (le comparateur ne le date pas). */
  sortie?: Sortie | null;
}

/** Une annonce officielle de l'éditeur sur Steam (`metadata/possede.rs`). */
export interface GameNews {
  titre: string;
  url: string;
  /** Unix en secondes. */
  date: number;
  /** Début du texte, dans la langue de l'éditeur (Steam ne traduit pas les annonces). */
  extrait: string;
  image?: string | null;
}

/** Ce que Steam ajoute à la fiche d'un jeu de la bibliothèque (commande `owned_game_sheet`). */
export interface OwnedGameSheet {
  appId: number;
  steam?: StoreSteamSheet | null;
  actualites: GameNews[];
  /** Tous les contenus additionnels, possédés d'abord (la fiche en montre 5, puis plus). Vide hors Steam. */
  dlc: number[];
  dlcPossedes: number[];
}

/** Bas de la fiche produit, chargé à la demande (`store_game_extras`). */
export interface StoreExtras {
  dlc: StoreShelfItem[];
  similar: StoreShelfItem[];
  similarTags: string[];
}

/** Fiche produit boutique : comparatif de prix + métadonnée descriptive (IGDB, Steam). */
export interface StoreGame {
  gameId: string;
  title: string;
  coverUrl?: string | null;
  heroUrl?: string | null;
  appId?: number | null;
  /** Date de sortie `AAAA-MM-JJ`. */
  releaseDate?: string | null;
  developers?: string[];
  publishers?: string[];
  reviews?: StoreReview[];
  playersDay?: number | null;
  playersPeak?: number | null;
  /** Personnes qui suivent ce jeu sur le comparateur. */
  waitlisted?: number | null;
  /** Plus bas des 3 derniers mois et de l'année (même devise que `cheapestEver`). */
  low3m?: number | null;
  low1y?: number | null;
  steam?: StoreSteamSheet | null;
  /** Prix le plus bas jamais atteint, si connu. */
  cheapestEver?: number | null;
  /** Devise de `cheapestEver` (chaque offre porte la sienne). */
  currency?: string;
  /** Heure du relevé des offres, si ce sont les dernières connues (voir `StoreItem.releve`). */
  releve?: number | null;
  /** Offres par boutique, triées par prix croissant. */
  prices: StorePrice[];
  description?: string | null;
  genre?: string | null;
  developer?: string | null;
  year?: number | null;
  screenshots: string[];
  /** Affichée sans attendre IGDB, dont la part se demande ensuite (`storeGameComplement`). */
  aCompleter?: boolean;
}

/** Un ami Steam avec sa présence (commande Rust `steam_friends`). */
export interface Friend {
  steamId: string;
  name: string;
  avatarUrl: string;
  /** "in-game" | "online" | "away" | "busy" | "snooze" | "offline" */
  state: string;
  /** Jeu en cours (si en jeu). */
  gameName?: string | null;
  profileUrl: string;
}

/** Profil Steam de l'utilisateur connecté (commande Rust `steam_me`), pour l'en-tête. */
export interface SteamProfile {
  steamId: string;
  name: string;
  avatarUrl: string;
  profileUrl: string;
}

/** Un succès Steam d'un jeu (commande Rust `steam_achievements`). */
export interface SteamAchievement {
  /** Vide pour un succès caché encore verrouillé (`cache`). */
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  /** Date de déblocage, Unix en secondes. */
  unlockedAt?: number | null;
  /** Part des joueurs qui l'ont débloqué, en %. */
  rarete?: number | null;
  /** Avancement d'un succès à paliers pas encore débloqué. */
  progression?: { actuel: number; max: number } | null;
  /** Succès caché encore verrouillé : ni nom ni description, comme sur Steam. */
  cache: boolean;
}

/** Les succès d'un jeu Steam pour l'utilisateur (commande Rust `steam_achievements`). */
export interface SteamAchievements {
  unlocked: number;
  total: number;
  items: SteamAchievement[];
}

/** Un ami dans la vue « Jeux en commun » (commande Rust `friends_common`). */
export interface FriendLib {
  steamId: string;
  name: string;
  avatarUrl: string;
  /** Vrai si sa bibliothèque est privée (illisible) → non filtrable. */
  private: boolean;
  /** Nombre de jeux qu'il possède en commun avec moi. */
  commonCount: number;
}

/** Un de MES jeux Steam, avec les amis qui le possèdent aussi. */
export interface CommonGame {
  id: string;
  title: string;
  coverUrl?: string | null;
  /** SteamIDs des amis (lisibles) qui possèdent ce jeu. */
  owners: string[];
}

/** Charge utile de la commande `friends_common`. */
export interface FriendsCommon {
  friends: FriendLib[];
  games: CommonGame[];
  fetchedAt: number;
}

/* ── Service social Torii (comptes, amis, présence) ─────────────────────────── */

/**
 * Un appareil connecté au compte Torii.
 *
 * `id` est un identifiant public : l'empreinte du jeton, elle, ne quitte jamais le
 * serveur. `current` marque cet ordinateur-ci — sans quoi le seul faux pas possible de
 * l'écran serait de se déconnecter soi-même en croyant fermer une autre machine.
 */
export interface ToriiDevice {
  id: string;
  device: string;
  /** Instants Unix en secondes, comme toutes les dates du service. */
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
}

/** Le compte Torii de l'utilisateur. */
export interface ToriiAccount {
  id: string;
  email: string;
  displayName: string;
  /** Code à donner de la main à la main pour se faire ajouter. */
  friendCode: string;
  steamId?: string | null;
  /** Autorise les amis Steam à nous retrouver (les deux côtés doivent l'activer). */
  steamDiscoverable: boolean;
  /**
   * Mes amis peuvent-ils consulter ma bibliothèque ? ⚠️ Distinct de la synchronisation
   * (`SocialPrefs.syncLibrary`) : on peut envoyer sa bibliothèque pour la retrouver sur
   * son mobile sans la montrer à personne.
   */
  shareLibrary: boolean;
  /** Revendeurs masqués du comparatif. Absent : le serveur ne connaît pas encore cette liste. */
  hiddenStores?: string[];
  /**
   * Quand le pseudo pourra de nouveau changer (instant Unix, en secondes) : un changement tous
   * les 30 jours. `null` ou absent : il peut changer maintenant.
   */
  displayNameChangeableAt?: number | null;
}

/**
 * État d'un ami. `offline` signifie « aucune nouvelle depuis 90 s », donc Torii fermé —
 * et non « ne joue pas » : une partie lancée sans Torii reste invisible.
 */
export type ToriiStatus = "in-game" | "online" | "away" | "offline";

export interface ToriiFriend {
  id: string;
  displayName: string;
  /** SteamID si l'ami s'est rendu découvrable : permet de fusionner avec sa fiche Steam. */
  steamId?: string | null;
  status: ToriiStatus;
  /** Clé de jeu cross-launcher, pour reconnaître le même jeu d'un launcher à l'autre. */
  gameKey?: string | null;
  gameTitle?: string | null;
  /** Début de la partie (Unix), pour afficher « depuis 1 h 20 ». */
  since?: number | null;
}

/** Une personne sans présence : demande d'ami en attente, ou suggestion. */
export interface ToriiPerson {
  id: string;
  displayName: string;
  steamId?: string | null;
}

/** Un compte qu'on a bloqué : il ne peut plus nous inviter, et ne nous voit plus. */
export interface ToriiBlocked {
  id: string;
  displayName: string;
  /** Date du blocage (Unix). */
  blockedAt: number;
}

/** Résultat d'une connexion : le compte, et s'il vient d'être créé. */
/**
 * Issue d'une validation de code.
 *
 * 🔑 `account` est `null` en inscription : le compte **n'existe pas encore** côté serveur.
 * Ce n'est pas une donnée manquante, c'est l'état réel — il naîtra au choix du pseudo,
 * et jamais avant.
 */
export interface ToriiSignIn {
  account: ToriiAccount | null;
  created: boolean;
  /** Laissez-passer à rendre avec le pseudo. Ne vit qu'en mémoire, expire en 15 min. */
  signupToken: string | null;
}

export interface ToriiCircle {
  friends: ToriiFriend[];
  incoming: ToriiPerson[];
  outgoing: ToriiPerson[];
}

/**
 * Ce qu'on laisse voir de soi aux amis :
 *   - `offline`  : personne ne te voit ;
 *   - `online`   : ils te savent connecté, sans savoir à quoi tu joues ;
 *   - `detailed` : ils voient le jeu et depuis quand.
 */
export type PresenceMode = "offline" | "online" | "detailed";

/** Réglages de partage. Le mode est `offline` tant qu'on n'a rien choisi. */
export interface SocialPrefs {
  presenceMode?: PresenceMode | null;
  /** Ancien réglage booléen, encore lu pour ne pas réinitialiser les comptes existants. */
  sharePresence: boolean;
  awayAfterMinutes: number;
  /** Afficher un bandeau quand un ami commence à jouer. */
  notifyFriendLaunch: boolean;
  /** Afficher un bandeau quand quelqu'un demande à être ami. */
  notifyFriendRequest: boolean;
  /** Le rapprochement Steam ↔ Torii a déjà été proposé : on ne repasse jamais derrière. */
  steamAutoLinked: boolean;
  /**
   * Envoyer sa bibliothèque au service Torii. Faux par défaut : ce qu'on possède ne
   * quitte pas la machine tant qu'on ne l'a pas demandé.
   */
  syncLibrary: boolean;
  /**
   * Envoyer aussi le temps de jeu, pour le retrouver sur ses autres appareils. Faux par défaut,
   * et jamais visible des amis.
   */
  syncPlaytime?: boolean;
  /** Identifiant de CET appareil sur le serveur (créé au premier envoi). */
  deviceId?: string | null;
  /** Dernier envoi réussi : compte visé et empreinte du contenu. */
  lastLibrarySync?: { accountId: string; digest: string } | null;
}

/** Un jeu tel qu'il voyage entre appareils : de quoi l'afficher et le croiser, rien de plus. */
export interface LibGame {
  /** Clé cross-launcher, la même que celle de la présence (`igdb:…` ou `title:…`). */
  key: string;
  title: string;
  /** Tous les launchers où la personne le possède. */
  platforms: string[];
  cover?: string | null;
  /** Le jeu vient du **partage familial Steam** : la personne y a accès, mais il ne lui
      appartient pas. Absent = possédé, le cas courant. */
  familyShared?: boolean;
  /** L'appid Steam quand le jeu y est possédé (envoyé par les versions récentes du PC). */
  steamAppId?: number;
}

/** Le temps de jeu d'un jeu, lisible par son seul propriétaire (`GET /v1/library-stats/…`). */
export interface StatsJeu {
  key: string;
  minutes?: number;
  lastPlayed?: number;
}

/** Une ligne d'index : un appareil, à moi ou à un ami qui partage sa bibliothèque. */
export interface LibraryEntry {
  accountId: string;
  displayName: string;
  deviceId: string;
  deviceName: string;
  digest?: string | null;
  gameCount: number;
  sizeBytes: number;
  updatedAt: number;
}

export interface LibraryIndex {
  mine: LibraryEntry[];
  friends: LibraryEntry[];
}

/** La bibliothèque d'un appareil, telle que le serveur la rend. */
export interface LibrarySnapshot {
  version: number;
  deviceId: string;
  deviceName: string;
  updatedAt: number;
  games: LibGame[];
}

/** Ce qu'a donné une tentative de synchronisation. */
export interface SyncResult {
  uploaded: boolean;
  gameCount: number;
  digest: string;
  /** Pourquoi rien n'est parti : `off`, `deconnecte` ou `inchange`. */
  skipped?: "off" | "deconnecte" | "inchange" | null;
}

/** Un jeu de la wishlist Steam enrichi de prix (commande Rust `steam_wishlist`). */
export interface WishlistItem {
  appId: number;
  /** Identifiant ITAD (ouvre la fiche Boutique) ; vide si absent d'ITAD. */
  gameId: string;
  title: string;
  coverUrl: string;
  /**
   * Jaquette de repli (boxart ITAD) si la capsule Steam n'existe pas — c'est le cas
   * de beaucoup de jeux récents ou pas encore sortis.
   */
  coverFallbackUrl?: string | null;
  /** Meilleur prix actuel ; null si aucune offre / non résolu. */
  price?: number | null;
  /**
   * Devise des montants (`EUR`, `USD`…), renvoyée par Rust avec eux. À passer à
   * `formatPrix` : jamais supposée côté interface. Absente des données fictives.
   */
  currency?: string;
  normalPrice?: number | null;
  savings: number;
  storeName: string;
  buyUrl: string;
  /** Plus bas prix historique, si connu (même devise que `price`). */
  historyLow?: number | null;
  /** Heure du relevé d'un prix de secours (voir `StoreItem.releve`). */
  releve?: number | null;
}

/** Critère de tri de la bibliothèque. */
export type SortKey = "recent" | "alpha" | "playtime";
