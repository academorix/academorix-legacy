#!/usr/bin/env node
/*
 * Adds new strings to the English, Arabic and Russian catalogues in one locked step, so two
 * builders working side by side never overwrite each other's keys.
 *
 *   node apps/academorix/mobile/scripts/add-strings.mjs <fragment.json>
 *
 * The fragment is { "<key>": { "en": "…", "ar": "…", "ru": "…" }, … }. Every key needs all three
 * languages. An existing key with the same text is left alone; an existing key with different text
 * is an error (nothing is written), so a screen never silently changes another screen's wording.
 * Keys go in at their sorted place; the files keep their two-space JSON layout.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// ADD_STRINGS_LOCALES points the script at another folder (the script's own test uses a copy).
const LOCALES =
  process.env.ADD_STRINGS_LOCALES ??
  join(here, "..", "..", "..", "packages", "figentra", "i18n", "assets", "lang");
const LANGS = ["en", "ar", "ru"];
const LOCK = join(tmpdir(), "academorix-add-strings.lock");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function lock() {
  for (let i = 0; i < 600; i++) {
    try {
      mkdirSync(LOCK);
      return;
    } catch {
      // A lock older than a minute was left by a run that died: take it over.
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > 60_000)
          rmSync(LOCK, { recursive: true, force: true });
      } catch {}
      await sleep(100);
    }
  }
  throw new Error("could not take the catalogue lock after 60 s");
}

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error("usage: node apps/academorix/mobile/scripts/add-strings.mjs <fragment.json>");
  process.exit(2);
}
const fragment = JSON.parse(readFileSync(resolve(file), "utf8"));
for (const [key, v] of Object.entries(fragment)) {
  for (const l of LANGS) {
    if (typeof v?.[l] !== "string" || v[l].trim() === "") {
      console.error(`${key}: missing "${l}" text`);
      process.exit(1);
    }
  }
  if (/[—–]/.test(v.en) || /[—–]/.test(v.ru)) {
    console.error(`${key}: no em or en dashes in copy`);
    process.exit(1);
  }
}

await lock();
try {
  const next = {};
  for (const l of LANGS) {
    const path = join(LOCALES, `${l}.json`);
    const catalogue = JSON.parse(readFileSync(path, "utf8"));
    const entries = Object.entries(catalogue);
    for (const [key, v] of Object.entries(fragment)) {
      if (key in catalogue) {
        if (catalogue[key] !== v[l]) {
          console.error(`${key}: already in ${l}.json with different text; use a new key`);
          // Not process.exit: it would skip the finally and leave the lock behind for every later run.
          process.exitCode = 1;
          throw new Error("catalogue unchanged");
        }
        continue;
      }
      let at = entries.findIndex(([k]) => k.localeCompare(key, "en") > 0);
      if (at < 0) at = entries.length;
      entries.splice(at, 0, [key, v[l]]);
    }
    next[path] = `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
  }
  for (const [path, text] of Object.entries(next)) writeFileSync(path, text);
  console.log(`added ${Object.keys(fragment).length} keys (en, ar, ru)`);
} catch (e) {
  if (e?.message !== "catalogue unchanged") throw e;
} finally {
  rmSync(LOCK, { recursive: true, force: true });
}
