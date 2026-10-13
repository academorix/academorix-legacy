import { SQLDatabase } from "encore.dev/storage/sqldb";

/**
 * Structure's own Postgres database (Encore provisions one per service).
 * Migrations are plain SQL in ./migrations/.
 */
export const db = new SQLDatabase("structure", {
  migrations: {
    path: "./migrations",
  },
});
