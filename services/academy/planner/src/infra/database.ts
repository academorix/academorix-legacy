// Encore reads a migrations path as a folder at or below the declaring file, so the database is declared in
// ../database/database.ts, beside its migrations; this file is the resource file the rest of the service imports.
export { db } from "../database/database";
