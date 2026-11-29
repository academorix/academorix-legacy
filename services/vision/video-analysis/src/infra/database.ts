import { SQLDatabase } from "encore.dev/storage/sqldb";

export const db = new SQLDatabase("video_analysis", { migrations: "../database/migrations" });
