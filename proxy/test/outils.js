import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const libre = { limit: async () => ({ success: true }) };

/** Toutes les limites du Worker, ouvertes. */
export const limites = () =>
  Object.fromEntries(["RL_TOTAL", "RL_AMONT", "RL_WEB", "RL_COMPTE", "RL_VISITEURS", "RL_VISITEUR"].map((l) => [l, libre]));

/** Une base D1 de test : la vraie migration, dans SQLite en mémoire. */
export function baseDeTest() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0001_memoire.sql", import.meta.url), "utf8"));
  const preparer = (sql, valeurs = []) => ({
    bind: (...v) => preparer(sql, v),
    executer: () => ({ results: sqlite.prepare(sql).all(...valeurs) }),
  });
  return {
    sqlite,
    prepare: (sql) => preparer(sql),
    /** Comme D1 : tout passe, ou rien. */
    batch: async (requetes) => {
      sqlite.exec("BEGIN");
      try {
        const rendus = requetes.map((q) => q.executer());
        sqlite.exec("COMMIT");
        return rendus;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
