-- Torii — migration 0007 : la wishlist suit le compte.
--
-- Appliquer AVANT de déployer le Worker : les routes `/v1/me/wishlist` et la suppression
-- d'un compte (`DELETE /v1/me`) lisent et vident ces tables.
--   npx wrangler d1 execute torii --remote --file=migrations/0007_wishlist.sql
--
-- Rejouable : les tables ne sont créées que si elles manquent.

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
