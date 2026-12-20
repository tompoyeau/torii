-- La mémoire commune : ce que le comparateur a dit de chaque jeu, pour tous les joueurs.
-- Une ligne par jeu ET par question (`prix/FR`, `abonnements/FR`, `steam`).
CREATE TABLE memoire (
  genre   TEXT    NOT NULL,
  cle     TEXT    NOT NULL,
  donnees TEXT,                          -- JSON tel que reçu ; NULL : ITAD ne cite pas ce jeu
  releve  INTEGER NOT NULL,              -- quand ITAD l'a dit (Unix, secondes)
  expire  INTEGER,                       -- fin de la première offre qui se termine
  demande INTEGER NOT NULL,              -- dernière fois qu'un joueur l'a demandé, à six heures près
  vues    INTEGER NOT NULL DEFAULT 0,    -- tranches de six heures où on l'a demandé ; prix seulement
  PRIMARY KEY (genre, cle)
) WITHOUT ROWID;

-- Les jeux à rafraîchir d'avance, sans parcourir la table. Partiel : le reste n'y coûte rien.
CREATE INDEX memoire_vues ON memoire (vues) WHERE vues > 0;

-- Lignes écrites par jour : le quota gratuit est partagé avec la base des comptes.
CREATE TABLE ecritures (
  jour TEXT PRIMARY KEY,
  n    INTEGER NOT NULL
) WITHOUT ROWID;
