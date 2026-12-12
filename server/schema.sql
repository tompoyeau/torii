-- Torii — schéma du service social (Cloudflare D1 / SQLite).
--
-- Appliquer : npx wrangler d1 execute torii --remote --file=schema.sql
--
-- Principes tenus par ce schéma :
--   * Aucun mot de passe n'est stocké : la connexion se fait par code à usage unique
--     envoyé par e-mail (voir src/auth.js).
--   * Rien de secret n'est stocké en clair : codes de connexion et jetons de session
--     ne sont conservés que hachés (SHA-256 + poivre serveur).
--   * La présence est éphémère par construction : chaque ligne porte sa date de
--     péremption et n'est jamais archivée. Il n'existe donc AUCUN historique de ce que
--     les gens jouent, et c'est volontaire.

-- Un compte Torii. L'e-mail est l'identité ; il est normalisé (minuscules, sans espaces).
CREATE TABLE IF NOT EXISTS accounts (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE,
  display_name       TEXT NOT NULL,
  -- Code court partagé de la main à la main pour se faire ajouter. C'est le SEUL moyen
  -- d'ajouter quelqu'un : inviter par e-mail permettrait de tester une liste d'adresses
  -- pour découvrir qui utilise Torii.
  friend_code        TEXT NOT NULL UNIQUE,
  -- SteamID associé (facultatif), pour suggérer des amis Steam déjà sur Torii.
  steam_id           TEXT,
  -- 🔑 La suggestion par Steam n'a lieu QUE si les deux personnes l'ont activée.
  steam_discoverable INTEGER NOT NULL DEFAULT 0,
  -- Les amis peuvent-ils consulter ma bibliothèque ? Éteint par défaut, comme le partage
  -- de présence. ⚠️ À ne pas confondre avec le fait de SYNCHRONISER : synchroniser sert à
  -- retrouver sa bibliothèque sur son propre mobile et ne dépend pas de ce drapeau ; ce
  -- drapeau n'ouvre que la lecture par les amis (voir src/library.js).
  share_library      INTEGER NOT NULL DEFAULT 0,
  created_at         INTEGER NOT NULL,
  -- Revendeurs masqués du comparatif de prix, en liste JSON : le même choix sur tous les
  -- appareils. Le compte en est la référence dès qu'on est connecté.
  hidden_stores      TEXT NOT NULL DEFAULT '[]',
  -- Clé d'unicité du pseudo (cf. src/pseudo.js) : sans casse, sans accents, sans
  -- séparateurs. NULL pour un ancien doublon, qui garde son pseudo jusqu'au prochain changement.
  display_name_key   TEXT,
  -- Dernier changement de pseudo, un par mois au plus. NULL = jamais : le premier est libre.
  display_name_changed_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_display_name_key
  ON accounts(display_name_key) WHERE display_name_key IS NOT NULL;
-- 🔑 UNIQUE, et pas seulement un index de recherche. Deux comptes Torii portant le même
-- SteamID rendaient les suggestions ambiguës (deux propositions pour une personne), la
-- fusion côté client arbitraire (le premier arrivé absorbe l'identité Steam, le second
-- s'affiche en double et paraît mort) et la présence contradictoire. Le contrôle est fait
-- dans `updateMe`, mais il est ici aussi : deux requêtes simultanées passeraient à travers
-- un contrôle applicatif seul.
CREATE UNIQUE INDEX IF NOT EXISTS accounts_steam ON accounts(steam_id) WHERE steam_id IS NOT NULL;

-- Code de connexion en cours de validité (un seul à la fois par e-mail).
CREATE TABLE IF NOT EXISTS login_codes (
  email      TEXT PRIMARY KEY,
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  -- Nombre d'essais ratés : au-delà de MAX_ATTEMPTS le code est brûlé, ce qui empêche
  -- de deviner 6 chiffres par force brute.
  attempts   INTEGER NOT NULL DEFAULT 0,
  sent_at    INTEGER NOT NULL,
  -- Envois dans la fenêtre courante. Sans ce compteur, attendre le délai minimal entre
  -- deux envois suffirait à inonder la boîte mail de quelqu'un d'autre indéfiniment.
  -- La ligne disparaît dès qu'une connexion réussit : un utilisateur légitime ne le voit
  -- jamais, seul quelqu'un qui n'arrive pas à se connecter fait monter le compteur.
  sends        INTEGER NOT NULL DEFAULT 1,
  window_start INTEGER NOT NULL
);

-- Codes faux par adresse, sur 24 h. `attempts` ci-dessus borne les essais d'UN code ;
-- celle-ci borne leur somme, sinon redemander un code remettrait le compteur à zéro.
CREATE TABLE IF NOT EXISTS login_echecs (
  email  TEXT PRIMARY KEY,
  echecs INTEGER NOT NULL,
  depuis INTEGER NOT NULL
);

-- Sessions ouvertes. Une par appareil : le PC et (plus tard) le mobile coexistent, et
-- on peut en révoquer une sans toucher aux autres.
--
-- 🔑 `last_seen_at` n'est pas décoratif : c'est lui qui fait expirer une session dormante
-- (SESSION_TTL dans auth.js) et qui alimente la liste « mes appareils ». Il n'est
-- rafraîchi qu'une fois par jour et par appareil — le client bat le cœur toutes les 30 s,
-- l'écrire à chaque requête consommerait à lui seul tout le quota d'écritures D1.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  -- Identifiant PUBLIC de l'appareil, montré dans la liste et cité pour le déconnecter.
  -- Distinct de l'empreinte, qui est un secret dérivé et ne sort jamais du serveur.
  id           TEXT,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device       TEXT,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_id ON sessions(id) WHERE id IS NOT NULL;

-- Relation d'amitié, toujours réciproque une fois acceptée. La paire est stockée une
-- seule fois (demandeur, destinataire) ; les lectures interrogent les deux colonnes.
CREATE TABLE IF NOT EXISTS friendships (
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  state        TEXT NOT NULL CHECK (state IN ('pending', 'accepted')),
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS friendships_addressee ON friendships(addressee_id, state);

-- Compteurs journaliers (UTC) : e-mails envoyés, codes et comptes par réseau (cf. src/quotas.js).
-- 🔑 Les réseaux n'y figurent que par une empreinte, qui change chaque jour : aucune adresse IP
-- n'est écrite. Les jours passés s'effacent la nuit suivante.
CREATE TABLE IF NOT EXISTS quotas_jour (
  cle  TEXT NOT NULL,
  jour INTEGER NOT NULL,
  n    INTEGER NOT NULL,
  PRIMARY KEY (cle, jour)
) WITHOUT ROWID;

-- Demandes d'ami envoyées par compte et par jour (UTC) : un plafond quotidien.
CREATE TABLE IF NOT EXISTS invitations_jour (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  jour       INTEGER NOT NULL,
  envoyees   INTEGER NOT NULL
);

-- Demandes refusées, comptées : au 3e refus de la même personne, elle ne peut plus
-- redemander pendant 10 jours (cf. src/social.js). Oubliées au bout d'un mois sans refus.
CREATE TABLE IF NOT EXISTS refus_amis (
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  refus        INTEGER NOT NULL DEFAULT 1,
  refuse_at    INTEGER NOT NULL,
  PRIMARY KEY (requester_id, addressee_id)
);

-- Comptes bloqués : le bloqué ne peut plus inviter (le compte lui paraît introuvable) et
-- les deux ne se croisent plus dans les suggestions.
CREATE TABLE IF NOT EXISTS blocages (
  blocker_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS blocages_blocked ON blocages(blocked_id);

-- Présence courante. Une ligne par compte, écrasée à chaque battement de cœur.
-- `expires_at` fait tout le travail : plus de battement (Torii fermé, PC endormi,
-- réseau coupé) et la personne devient hors ligne toute seule.
CREATE TABLE IF NOT EXISTS presence (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  status     TEXT NOT NULL CHECK (status IN ('in-game', 'online', 'away')),
  -- Clé de jeu cross-launcher : « igdb:1942 » quand on la connaît, sinon
  -- « title:<titre normalisé> ». C'est ce qui permet de reconnaître le même jeu
  -- entre un ami sur GOG et un autre sur Steam.
  game_key   TEXT,
  game_title TEXT,
  since      INTEGER,
  expires_at INTEGER NOT NULL
);

-- Index des bibliothèques synchronisées. 🔑 La liste des jeux n'est PAS ici : elle vit
-- dans R2, un objet JSON par appareil (`lib/<compte>/<appareil>.json`). Une ligne par jeu
-- et par personne, c'est ~1 000 écritures par resynchronisation contre 100 000 par jour
-- offertes — le service s'arrêterait à une centaine de joueurs. Cette table ne garde donc
-- que de quoi savoir, SANS rien télécharger, si une bibliothèque a changé.
--
-- ⚠️ Première donnée durable du service : la promesse « aucun historique » ne concerne
-- que la présence. Ici on sait ce que les gens possèdent — jamais ce qu'ils jouent.
--
-- Une ligne par APPAREIL : deux PC n'ont pas la même bibliothèque, et s'ils écrivaient au
-- même endroit le dernier passé effacerait l'autre indéfiniment.
CREATE TABLE IF NOT EXISTS libraries (
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  device_id   TEXT NOT NULL,
  device_name TEXT NOT NULL,
  -- Empreinte opaque calculée par le client : elle sert d'ETag à la lecture (304 sans
  -- lecture R2 ni transfert) et évite de renvoyer une bibliothèque qui n'a pas bougé.
  digest      TEXT NOT NULL,
  game_count  INTEGER NOT NULL,
  size_bytes  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (account_id, device_id)
);
-- Pas d'index supplémentaire : la clé primaire commence par `account_id`, donc « les
-- appareils de cette personne » est déjà une recherche par préfixe.

-- Relevé quotidien du service : une ligne par jour UTC, écrite par le cron. Rien
-- n'enregistrait l'histoire (la présence expire, les comptes ne font que grossir), donc
-- on connaissait l'état sans jamais connaître la pente — or c'est la pente qui dit s'il
-- faut passer au plan payant, et quand. Que des décomptes : jamais qui, jamais quoi.
CREATE TABLE IF NOT EXISTS stats (
  jour         TEXT PRIMARY KEY,   -- AAAA-MM-JJ en UTC
  comptes      INTEGER NOT NULL,
  biblios      INTEGER NOT NULL,
  actifs_7j    INTEGER NOT NULL,   -- comptes vus dans les 7 derniers jours
  -- 🔑 Le PIC du jour, pas la valeur au moment du relevé : c'est lui qui se compare au
  -- plafond de présence simultanée. Une mesure unique par nuit vaudrait zéro.
  pic_en_ligne INTEGER NOT NULL,
  releve_at    INTEGER NOT NULL
);

-- Relevé des téléchargements GitHub (cf. migration 0004 et src/releves.js), relayé vers
-- Umami chaque nuit. L'audience du site, elle, va directement à Umami (table `hits`
-- supprimée par la migration 0005).
CREATE TABLE IF NOT EXISTS github_releve (
  jour        TEXT PRIMARY KEY,
  installeurs INTEGER NOT NULL,
  controles   INTEGER NOT NULL
);

-- La wishlist Torii du compte : les jeux suivis avec le cœur de la Boutique, sur tous les
-- appareils (cf. src/wishlist.js). Une ligne par jeu : deux appareils peuvent ajouter et
-- retirer en même temps sans s'effacer l'un l'autre. `game_id` = identifiant ITAD.
CREATE TABLE IF NOT EXISTS wishlist (
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id     TEXT NOT NULL,
  steam_appid INTEGER,
  title       TEXT NOT NULL,
  cover_url   TEXT,
  added_at    INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
);

-- Copie de la wishlist STEAM, déposée par le PC (liste JSON, dans l'ordre de Steam) : le web
-- ne peut pas la lire lui-même. Une seule écriture par dépôt, quelle que soit sa taille.
CREATE TABLE IF NOT EXISTS wishlist_steam (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  items      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Jeux hors launcher (ajoutés à la main, détectés) : la liste entière, en JSON, et sa version.
-- Chaque PC la fusionne avec la sienne et la réécrit d'un coup, à condition qu'elle en soit
-- toujours à la version qu'il a lue (cf. src/horsLauncher.js).
CREATE TABLE IF NOT EXISTS hors_launcher (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  items      TEXT NOT NULL,
  version    INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
