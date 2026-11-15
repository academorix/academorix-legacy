/*
 * The platform word catalogue as the site is served it, for the tests: the seed file the backend
 * loads (services/comms/marketing/seed/site-words.json), shaped like `SiteWordsPayload`. A phrase
 * with a `<key>.free` form takes it only when `free` is true (the server's `resolveWordsFor` does
 * the same for an academy whose trial is free; the `.free` keys themselves are never sent).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { wordsFor } from "../../lib/words.ts";

const SEED_PENDING = fileURLToPath(import.meta.url);
const SEED = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "services",
  "comms",
  "marketing",
  "seed",
  "site-words.json",
);

const raw = JSON.parse(readFileSync(SEED, "utf8"));
const seed = Array.isArray(raw) ? raw : raw.words;
/**
 * Phrases the site reads that the backend's seed does not carry yet (wave 3j: the backend folds
 * `pending-words.json` into the seed and deletes it; a key the seed already has wins, so the two
 * never disagree).
 */
const pending = JSON.parse(readFileSync(join(dirname(SEED_PENDING), "pending-words.json"), "utf8"));
/** Every seed entry: `{ key, en, ar, ru, where?, limit? }`. */
export const SEED_ENTRIES = [...seed, ...pending.filter((p) => !seed.some((e) => e.key === p.key))];

/** The payload a site is served (`words` of /sites/resolve). */
export function payload({ free = false } = {}) {
  const by = new Map(SEED_ENTRIES.map((e) => [e.key, e]));
  const words = { en: {}, ar: {}, ru: {} };
  for (const e of SEED_ENTRIES) {
    if (e.key.endsWith(".free")) continue;
    const f = free ? by.get(`${e.key}.free`) : undefined;
    for (const l of ["en", "ar", "ru"]) {
      const v = f?.[l] ?? e[l];
      if (typeof v === "string" && v !== "") words[l][e.key] = v;
    }
  }
  return { version: "test.0", words };
}

export const DATA = payload();
/** The words of each language, grouped as the components read them (`W.en.content.filters`). */
export const W = { en: wordsFor(DATA, "en"), ar: wordsFor(DATA, "ar"), ru: wordsFor(DATA, "ru") };
