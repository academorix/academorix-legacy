import { SQLDatabase } from "encore.dev/storage/sqldb";

/** The registry's own database — platform-level, no tenant RLS (nothing here belongs to a tenant). */
export const db = new SQLDatabase("person_registry", { migrations: "./migrations" });
