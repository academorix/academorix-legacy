import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("assistant", { migrations: "../database/migrations" });
