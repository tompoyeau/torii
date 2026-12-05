-- Torii — migration 0008 : les jeux hors launcher suivent le compte.
--
-- Appliquer AVANT de déployer le Worker : les routes `/v1/me/hors-launcher` et la suppression
-- d'un compte (`DELETE /v1/me`) lisent et vident cette table.
--   npx wrangler d1 execute torii --remote --file=migrations/0008_hors_launcher.sql
--
-- Rejouable : la table n'est créée que si elle manque.

-- Jeux hors launcher (ajoutés à la main, détectés) : la liste entière, en JSON, et sa version.
-- Chaque PC la fusionne avec la sienne et la réécrit d'un coup, à condition qu'elle en soit
-- toujours à la version qu'il a lue (cf. src/horsLauncher.js).
CREATE TABLE IF NOT EXISTS hors_launcher (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  items      TEXT NOT NULL,
  version    INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
