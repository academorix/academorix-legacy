import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("scheduling", { migrations: "../database/migrations" });
