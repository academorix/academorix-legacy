/**
 * The dictionaries of the twelve on-demand languages (`ASSET_LOCALES`): static assets, not code.
 *
 * `scripts/land-i18n-assemble.mjs` writes `public/i18n/<code>.json` ({ strings, marks }); a
 * language's file is read the first time a page in that language renders and kept in memory for
 * the life of the isolate / server process. They are never imported, so they are not part of
 * the Worker bundle. Arabic and Russian are written in TypeScript (`./ar`, `./ru`) and served the
 * same way: `scripts/gen-dictionary-assets.mjs` writes `public/i18n/{ar,ru}.json` (ACA-2031), with
 * a section's own words in `scoped` when the dictionary has any (`Dictionary.scoped`).
 *
 *   - on Cloudflare (OpenNext) the file is fetched from the `ASSETS` binding of the Worker;
 *   - under `next dev`, `next start` and tests it is read from `public/i18n/` on disk.
 *
 * A language whose file is missing, unreadable or malformed answers `null`: the page then reads in
 * English (nothing is thrown, nothing is logged, and the failure is not cached for good: a later
 * request tries again after `RETRY_MS`).
 */
import { isAssetLocale, type Locale } from "../../../functions/i18n/locale.function";

import type { Dictionary } from "./translate.constant";

const RETRY_MS = 60_000;

/** Arabic and Russian: written in TypeScript, served as assets too (`scripts/gen-dictionary-assets.mjs`, ACA-2031). */
const FILE_LOCALES: ReadonlySet<Locale> = new Set<Locale>(["ar", "ru"] as Locale[]);

interface Entry {
  value: Promise<Dictionary | null>;
  /** When a failed read may be tried again (0: never, the read worked). */
  retryAt: number;
}

const cache = new Map<Locale, Entry>();

/** The Worker's static-assets binding, when this runs on Cloudflare. */
async function assetsBinding(): Promise<{ fetch(req: Request): Promise<Response> } | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = getCloudflareContext().env as {
      ASSETS?: { fetch(req: Request): Promise<Response> };
    };
    return env.ASSETS ?? null;
  } catch {
    return null;
  }
}

async function readJson(locale: Locale): Promise<unknown> {
  const binding = await assetsBinding();
  if (binding) {
    // The host is irrelevant to an assets binding: only the path selects the file.
    const res = await binding.fetch(new Request(`https://assets.local/i18n/${locale}.json`));
    if (!res.ok) throw new Error(`assets ${res.status}`);
    return res.json();
  }
  const [{ readFile }, { join }] = await Promise.all([
    import("node:fs/promises"),
    import("node:path"),
  ]);
  return JSON.parse(
    await readFile(join(process.cwd(), "public", "i18n", `${locale}.json`), "utf8"),
  );
}

/** A word list: an object whose every value is a string. */
function isWords(value: unknown): value is Record<string, string> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((w) => typeof w === "string")
  );
}

/**
 * The file's section words (`Dictionary.scoped`, `{ <section type>: { <English>: <word> } }`, or
 * `<section type>.<field>` for one field's words): a list that is malformed is left out, so its
 * strings read the shared words.
 */
function scopedOf(raw: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [type, words] of Object.entries(raw)) if (isWords(words)) out[type] = words;
  return out;
}

/** Accepts the file only when it has the dictionary shape. */
export function toDictionary(raw: unknown): Dictionary | null {
  if (!raw || typeof raw !== "object") return null;
  const { strings, marks } = raw as { strings?: unknown; marks?: unknown };
  if (!strings || typeof strings !== "object") return null;
  const scoped = "scoped" in raw ? scopedOf(raw.scoped) : {};
  return {
    strings: strings as Record<string, string>,
    marks: marks && typeof marks === "object" ? (marks as Record<string, string>) : {},
    ...(Object.keys(scoped).length ? { scoped } : {}),
  };
}

/**
 * The dictionary of a non-English language, or `null` for English and any language whose file
 * cannot be read (the caller then marks the page pending or keeps English).
 */
export function loadDictionary(locale: Locale, now = Date.now()): Promise<Dictionary | null> {
  if (!isAssetLocale(locale) && !FILE_LOCALES.has(locale)) return Promise.resolve(null);
  const hit = cache.get(locale);
  if (hit && (hit.retryAt === 0 || hit.retryAt > now)) return hit.value;
  const entry: Entry = {
    retryAt: 0,
    value: readJson(locale)
      .then((raw) => {
        const dict = toDictionary(raw);
        if (!dict) entry.retryAt = now + RETRY_MS;
        return dict;
      })
      .catch(() => {
        entry.retryAt = now + RETRY_MS;
        return null;
      }),
  };
  cache.set(locale, entry);
  return entry.value;
}

/** Test hook: forget what was read. */
export function resetDictionaries() {
  cache.clear();
}
