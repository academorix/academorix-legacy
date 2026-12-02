import { SQLDatabase } from "encore.dev/storage/sqldb";

/** The payroll database (ACA-2800): pay profiles, pay runs and their write infrastructure. */
export const db = new SQLDatabase("payroll", { migrations: "./migrations" });
