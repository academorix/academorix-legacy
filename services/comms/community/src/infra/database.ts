import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("community", { migrations: "../database/migrations" });
