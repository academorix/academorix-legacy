import { SQLDatabase } from "encore.dev/storage/sqldb";

/** The medical database — isolated: no other service reads it, nothing joins to it. */
export const db = new SQLDatabase("medical", { migrations: "../database/migrations" });
