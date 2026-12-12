-- Torii — migration 0010 : compteurs journaliers (e-mails envoyés, codes et comptes par réseau).
--
-- Appliquer AVANT de déployer le Worker : sans cette table, demander un code de connexion
-- échoue, donc plus personne ne peut se connecter. Rejouable sans conséquence.
--   npx wrangler d1 execute torii --remote --file=migrations/0010_quotas_jour.sql

-- Une ligne par compteur et par jour (UTC), effacée la nuit suivante (cf. src/quotas.js).
-- 🔑 Les réseaux n'y figurent que par une empreinte, qui change chaque jour : aucune adresse IP
-- n'est écrite, et on ne peut pas suivre une connexion d'un jour à l'autre.
CREATE TABLE IF NOT EXISTS quotas_jour (
  cle  TEXT NOT NULL,
  jour INTEGER NOT NULL,
  n    INTEGER NOT NULL,
  PRIMARY KEY (cle, jour)
) WITHOUT ROWID;
