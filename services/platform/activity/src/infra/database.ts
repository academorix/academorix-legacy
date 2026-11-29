import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("activity", { migrations: "../database/migrations" });
