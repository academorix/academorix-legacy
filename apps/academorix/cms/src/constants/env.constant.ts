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

/**
 * Document languages: the fifteen of the landing (`apps/academorix/landing/src/functions/i18n/locale.function.ts`; owner decision,
 * 16 Nov 2026). `id` is the landing's lowercase URL prefix, stored in each document's `language`
 * field and matched by the landing's `coalesce(language, "en") == $language` queries. EN is the base
 * language; AR, UR and FA render right-to-left on the site. Titles are in the language's own script
 * plus the English name. `beta`: a native reader has not read this language yet (the landing shows a
 * "Beta" chip); the desk groups those under "More languages (Beta)".
 */
export const LANGUAGES = [
  { id: "en", title: "English" },
  { id: "ar", title: "العربية (Arabic)" },
  { id: "ru", title: "Русский (Russian)", beta: true },
  { id: "hi", title: "हिन्दी (Hindi)", beta: true },
  { id: "ur", title: "اردو (Urdu)", beta: true },
  { id: "bn", title: "বাংলা (Bengali)", beta: true },
  { id: "ml", title: "മലയാളം (Malayalam)", beta: true },
  { id: "fil", title: "Filipino", beta: true },
  { id: "fa", title: "فارسی (Persian)", beta: true },
  { id: "zh-hans", title: "简体中文 (Chinese, Simplified)", beta: true },
  { id: "fr", title: "Français (French)", beta: true },
  { id: "es", title: "Español (Spanish)", beta: true },
  { id: "pt-br", title: "Português (Portuguese, Brazil)", beta: true },
  { id: "de", title: "Deutsch (German)", beta: true },
  { id: "tr", title: "Türkçe (Turkish)", beta: true },
] as const satisfies readonly { id: string; title: string; beta?: boolean }[];
export const BASE_LANGUAGE = "en";

/** The languages shown straight in each desk group; the rest sit under "More languages (Beta)". */
export const DESK_MAIN_LANGUAGES: readonly string[] = ["en", "ar", "ru"];
