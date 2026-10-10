/**
 * Public Studio configuration. The project id and dataset are public config, not secrets
 * (TASKLIST "Sanity CMS for the landing"). Tokens never live here — a human creates them in
 * sanity.io/manage and sets them as deployment secrets.
 *
 * `SANITY_STUDIO_*` variables are exposed to the Studio bundle by the Sanity CLI.
 */
export const projectId = process.env.SANITY_STUDIO_PROJECT_ID || "8h1qe8ww";
export const dataset = process.env.SANITY_STUDIO_DATASET || "production";

/** API version pinned for the Studio's own queries (Vision, i18n plugin). */
export const apiVersion = "2025-09-01";

/** Where the Presentation tool loads the landing site from (the landing dev server runs on :3100). */
export const previewOrigin = process.env.SANITY_STUDIO_PREVIEW_ORIGIN || "http://localhost:3100";

/** Document languages. EN is the base language; AR renders right-to-left on the site. */
export const LANGUAGES = [
  { id: "en", title: "English" },
  { id: "ar", title: "العربية (Arabic)" },
  { id: "ru", title: "Русский (Russian)" },
] as const;
export const BASE_LANGUAGE = "en";
