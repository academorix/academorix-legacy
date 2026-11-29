import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("person_registry", { migrations: "./migrations" });
