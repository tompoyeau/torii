-- Torii — migration 0009 : pseudos uniques et changés au plus une fois par mois, plafond
-- d'échecs de connexion par adresse, demandes d'ami bornées.
--
-- Appliquer AVANT de déployer le Worker : `authenticate` lit les deux nouvelles colonnes de
-- `accounts` à chaque requête connectée. Sans elles, plus personne ne peut se servir de son
-- compte.
--   npx wrangler d1 execute torii --remote --file=migrations/0009_securite.sql
--
-- Les deux `ALTER TABLE` échouent avec « duplicate column name » si la migration est
-- rejouée (sans conséquence) ; le reste n'est créé que s'il manque.
--
-- ⚠️ La clé des pseudos existants est remplie par le Worker lui-même (`remplirClesPseudos`,
-- au passage horaire du cron) : elle se calcule en JavaScript (accents, casse, séparateurs),
-- ce que SQLite ne sait pas faire. Dans l'heure qui suit le déploiement, toutes les clés
-- sont posées.

-- Clé d'unicité du pseudo (cf. src/pseudo.js) : sans casse, sans accents, sans séparateurs.
-- NULL tant que le cron ne l'a pas calculée, ou pour un ancien doublon (les deux comptes
-- gardent leur pseudo ; le second devra en choisir un libre au prochain changement).
ALTER TABLE accounts ADD COLUMN display_name_key TEXT;
-- Dernier changement de pseudo. NULL = jamais changé : le premier changement est libre.
ALTER TABLE accounts ADD COLUMN display_name_changed_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_display_name_key
  ON accounts(display_name_key) WHERE display_name_key IS NOT NULL;

-- Codes de connexion faux par adresse, sur 24 h. `login_codes.attempts` borne les essais
-- d'UN code ; celle-ci borne la somme, sinon redemander un code relance le compteur.
CREATE TABLE IF NOT EXISTS login_echecs (
  email  TEXT PRIMARY KEY,
  echecs INTEGER NOT NULL,
  depuis INTEGER NOT NULL
);

-- Demandes d'ami envoyées par compte et par jour (UTC). Une ligne par compte, réécrite.
CREATE TABLE IF NOT EXISTS invitations_jour (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  jour       INTEGER NOT NULL,
  envoyees   INTEGER NOT NULL
);

-- Demandes refusées : la même personne ne peut pas redemander avant 30 jours.
CREATE TABLE IF NOT EXISTS refus_amis (
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  refuse_at    INTEGER NOT NULL,
  PRIMARY KEY (requester_id, addressee_id)
);
