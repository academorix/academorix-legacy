import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("calendar_sync", { migrations: "../database/migrations" });
