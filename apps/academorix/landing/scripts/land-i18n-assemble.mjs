#!/usr/bin/env node
/*
 * Builds the on-demand languages' dictionaries (the twelve in `ASSET_LOCALES`) as static assets:
 *
 *   node scripts/land-i18n-assemble.mjs [--run <dir>] [--lang hi,ur] [--report <file>]
 *
 * Reads `<run>/master.json` ({ "s00001": "<English string>" … }) and every
 * `<run>/out/<lang>/chunk-NN.json` ({ "s00001": "<translation>" … }) of the translation run, and
 * writes `public/i18n/<code>.json`:
 *
 *   { "strings": { "<English>": "<translation>" }, "marks": {} }
 *
 * which `src/constants/marketing/content/dictionaries.constant.ts` loads lazily (from the Worker's ASSETS binding, or
 * from `public/` under `next dev`). The files are static assets: they are never bundled into the
 * Worker. Re-run it whenever the run adds chunks; the output is deterministic (sorted by id).
 *
 * Only translated entries are written. An entry is skipped (and listed in the report) when it is
 * missing or empty, or when its placeholders (`{x}`), tags, links / addresses or numbers differ from
 * the English string, or when it uses non-Latin digits: the same rules as the run's own checker.
 * A string the dictionary lacks is shown in English (never an error). `marks` is empty: the loader
 * derives an accent word's mark from `strings` when the marked word is a substring of the
 * translated title (`translate.ts`), else drops it (the lime marker then does not apply).
 *
 * Then it runs `land-legal.mjs --write` on the languages it wrote: a language with no native review
 * recorded keeps no legal or consent entry (CTO rulings of 29 Nov 2026, ACA-2837).
 *
 * `--run` defaults to `.claude/workflows-tmp/i18n-site` at the repository root. The run's
 * language folders are named `zh-Hans` and `pt-BR`; the assets are named after the URL prefix
 * (`zh-hans.json`, `pt-br.json`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The run's language folder → the asset's name (the URL prefix). */
export const LANGS = {
  hi: "hi",
  ur: "ur",
  bn: "bn",
  ml: "ml",
  fil: "fil",
  fa: "fa",
  "zh-Hans": "zh-hans",
  fr: "fr",
  es: "es",
  "pt-BR": "pt-br",
  de: "de",
  tr: "tr",
};

const NON_LATIN_DIGITS = /[٠-٩۰-۹०-९০-৯൦-൯]/;
const tokens = (s, re) => (s.match(re) ?? []).sort().join("|");

/**
 * Why `translation` may not replace `english`, or `null` when it may. Placeholders, markup, links
 * and addresses, and numbers must survive translation unchanged; digits stay Latin.
 */
export function skipReason(english, translation) {
  if (typeof translation !== "string" || !translation.trim()) return "empty";
  if (tokens(english, /\{[^}]*\}/g) !== tokens(translation, /\{[^}]*\}/g)) return "placeholders";
  if (tokens(english, /<\/?[a-z][^>]*>/gi) !== tokens(translation, /<\/?[a-z][^>]*>/gi))
    return "tags";
  const link = /https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.]+/g;
  if (tokens(english, link) !== tokens(translation, link)) return "links";
  if (tokens(english, /\d[\d,.]*/g) !== tokens(translation, /\d[\d,.]*/g)) return "numbers";
  if (NON_LATIN_DIGITS.test(translation)) return "digits";
  return null;
}

/**
 * One language's dictionary from the master strings and the chunks' translations.
 * Returns `{ dictionary, translated, total, skipped }`; `skipped` is `[{ id, reason, english }]`.
 */
export function assemble(master, chunks) {
  const strings = {};
  const skipped = [];
  const merged = Object.assign({}, ...chunks);
  for (const id of Object.keys(master).sort()) {
    const english = master[id];
    if (!(id in merged)) continue; // not translated yet: not a skip, the run is still going
    const reason = skipReason(english, merged[id]);
    if (reason) {
      skipped.push({ id, reason, english });
      continue;
    }
    strings[english] = merged[id];
  }
  return {
    dictionary: { strings, marks: {} },
    translated: Object.keys(strings).length,
    total: Object.keys(master).length,
    skipped,
  };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const run = resolve(arg("run") ?? join(WEB, "..", "..", ".claude", "workflows-tmp", "i18n-site"));
  const only = arg("lang")?.split(",");
  const master = JSON.parse(readFileSync(join(run, "master.json"), "utf8"));
  const outDir = join(WEB, "public", "i18n");
  mkdirSync(outDir, { recursive: true });
  const report = {};
  for (const [folder, code] of Object.entries(LANGS)) {
    if (only && !only.includes(folder) && !only.includes(code)) continue;
    const dir = join(run, "out", folder);
    const chunks = existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => /^chunk-\d+\.json$/.test(f))
          .sort()
          .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")))
      : [];
    const { dictionary, translated, total, skipped } = assemble(master, chunks);
    writeFileSync(join(outDir, `${code}.json`), JSON.stringify(dictionary));
    report[code] = { translated, total, skipped: skipped.length, skippedList: skipped };
    const byReason = {};
    for (const s of skipped) byReason[s.reason] = (byReason[s.reason] ?? 0) + 1;
    console.log(
      `${code.padEnd(8)} ${String(translated).padStart(5)} / ${total} translated, ${skipped.length} skipped ${JSON.stringify(byReason)}`,
    );
  }
  const file = arg("report");
  if (file) writeFileSync(file, JSON.stringify(report, null, 2));
  // Legal and consent text stays in the approved English where no native review is recorded.
  const legal = spawnSync(
    process.execPath,
    [join(WEB, "scripts", "land-legal.mjs"), "--write", "--lang", Object.keys(report).join(",")],
    { stdio: "inherit" },
  );
  if (legal.status !== 0) process.exit(legal.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
