import { SQLDatabase } from "encore.dev/storage/sqldb";

/** The video-allowance database (ACA-2796): the Video Analytics packs and their spends. */
export const db = new SQLDatabase("video_allowance", { migrations: "./migrations" });
