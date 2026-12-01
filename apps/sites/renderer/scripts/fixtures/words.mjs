/*
 * The platform word catalogue as the site is served it, for the tests: the seed file the backend
 * loads (services/academorix/comms/marketing/src/database/seeders/site-words.json), shaped like `SiteWordsPayload`. A phrase
 * with a `<key>.free` form takes it only when `free` is true (the server's `resolveWordsFor` does
 * the same for an academy whose trial is free; the `.free` keys themselves are never sent).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LOCALES } from "../../src/functions/locales.function.ts";
import { wordsFor } from "../../src/functions/words.function.ts";

const SEED = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "services",
  "academorix",
  "marketing",
  "src",
  "database",
  "seeders",
  "site-words.json",
);

const raw = JSON.parse(readFileSync(SEED, "utf8"));
const seed = Array.isArray(raw) ? raw : raw.words;
/** Every seed entry: `{ key, en, ar, ru, where?, limit? }`. */
export const SEED_ENTRIES = seed;

/** The payload a site is served (`words` of /sites/resolve). */
export function payload({ free = false } = {}) {
  const by = new Map(SEED_ENTRIES.map((e) => [e.key, e]));
  // All fifteen languages are in the payload's shape; a language the seed has no text for is empty
  // (the app reads English there).
  const words = Object.fromEntries(LOCALES.map((l) => [l, {}]));
  for (const e of SEED_ENTRIES) {
    if (e.key.endsWith(".free")) continue;
    const f = free ? by.get(`${e.key}.free`) : undefined;
    for (const l of LOCALES) {
      const v = f?.[l] ?? e[l];
      if (typeof v === "string" && v !== "") words[l][e.key] = v;
    }
  }
  return { version: "test.0", words };
}

export const DATA = payload();
/** The words of each language, grouped as the components read them (`W.en.content.filters`). */
export const W = { en: wordsFor(DATA, "en"), ar: wordsFor(DATA, "ar"), ru: wordsFor(DATA, "ru") };
