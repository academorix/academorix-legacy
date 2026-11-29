import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("workforce", { migrations: "../database/migrations" });
