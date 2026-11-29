import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("mediaday", { migrations: "../database/migrations" });
