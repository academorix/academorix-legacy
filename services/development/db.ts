import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("development", { migrations: "./migrations" });
