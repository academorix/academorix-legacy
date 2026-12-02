#!/usr/bin/env node
/*
 * Lists the English strings the twelve on-demand dictionaries (`public/i18n/<code>.json`) lack, as a
 * translation work list (a "delta"), and checks the translations that come back.
 *
 *   mise exec -- node --experimental-transform-types scripts/land-i18n-missing.mjs \
 *       [--lang hi,ur|all] [--out <run dir>] [--marks]   export
 *   node scripts/land-i18n-missing.mjs --check <run dir> [--lang hi,ur|all] [--report <file>]   check
 *
 * Export. The English strings are collected the way the site renders them (and the way
 * `land-i18n.mjs` and `locale-parity.test.mjs` read them): every document of the local snapshot,
 * the navigation and the site settings run through `translate()` with an empty dictionary, so the
 * technical fields and non-prose strings are left out (a lowercase single word counts as an
 * identifier, except the words of `land-i18n-display-words.json`, which are listed). A `titleMark` (the lime accent word of a
 * title) is NOT listed unless `--marks` is given: the twelve dictionaries never carried them as
 * strings (their `marks` are empty and the loader derives the mark from `strings`), and a mark
 * translated alone rarely sits inside the translated title. Same English, same entry: the first
 * place it appears is its `ctx`.
 *
 * The output is a run folder that `land-i18n-assemble.mjs --run <dir>` reads unchanged:
 *
 *   <dir>/master.json                      { "<id>": "<English>" }  the full list (ids are a hash of the text, stable between runs)
 *   <dir>/todo/<lang>/chunk-NN.json        [ { "id", "en", "ctx" } ]  at most 150 strings: what the translator gets
 *   <dir>/out/<lang>/chunk-000.json        { "<id>": "<translation>" }  what the dictionary already has (so the assembler keeps it)
 *   <dir>/out/<lang>/chunk-NN.json         { "<id>": "<translation>" }  what the translator writes back, same NN as the todo chunk
 *   <dir>/summary.json                     counts per language
 *
 * `<lang>` is the run's folder name (`zh-Hans`, `pt-BR`; the others as their code). A dictionary
 * entry that fails the check below (hand-edited) counts as missing and is sent again. Re-exporting
 * rewrites `todo/` and `chunk-000.json` only: assemble the returned chunks first.
 *
 * Check. For each language: every id of `todo/<lang>` has a translation, exactly once over all the
 * chunks, no id of another list, and each translation passes the assembler's rules (`skipReason`):
 * placeholders (`{x}`, `{{price:KEY}}`, `{{amount:KEY}}`, `{{currency}}`), tags, links and
 * addresses, numbers identical to the English; no non-Latin digits. Exit code 1 when anything fails.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LANGS, skipReason } from "./land-i18n-assemble.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Strings per chunk file. */
export const CHUNK_SIZE = 150;

/** `{{price:KEY}}`-style tokens, which the placeholder rule alone would only half-compare. */
const DOUBLE_BRACE = /\{\{[^}]*\}\}/g;

/** A stable id for an English string: `s` and ten hex digits of its hash (the run's `master.json` key). */
export function stringId(english, salt = "") {
  return `s${createHash("sha1")
    .update(salt + english)
    .digest("hex")
    .slice(0, 10)}`;
}

/**
 * `[{ en, ctx }]` (in reading order, no repeats) to the run's master `{ id: en }`.
 * Throws on an id collision, which would silently merge two strings.
 */
export function buildMaster(entries) {
  const master = {};
  const idOf = new Map();
  for (const { en } of entries) {
    if (idOf.has(en)) continue;
    const id = stringId(en);
    if (Object.hasOwn(master, id))
      throw new Error(`id collision: ${JSON.stringify(en)} and ${JSON.stringify(master[id])}`);
    master[id] = en;
    idOf.set(en, id);
  }
  return { master, idOf };
}

/** Splits a list into pieces of at most `size`. */
export function chunk(list, size = CHUNK_SIZE) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The chunk's file name for a 1-based number: `chunk-01.json` (`chunk-100.json` after 99). */
export const chunkName = (n) => `chunk-${String(n).padStart(2, "0")}.json`;

/**
 * What one dictionary lacks. `entries` is `[{ en, ctx }]`; a string counts as missing when the
 * dictionary has no entry for it or its entry would be skipped by the assembler.
 * Returns `{ missing: [{ en, ctx }], present: { en: translation }, invalid: [{ en, reason }] }`.
 */
export function findMissing(entries, strings) {
  const missing = [];
  const present = {};
  const invalid = [];
  for (const e of entries) {
    const tr = Object.prototype.hasOwnProperty.call(strings, e.en) ? strings[e.en] : undefined;
    if (tr === undefined) {
      missing.push(e);
      continue;
    }
    const reason = extraReason(e.en, tr) ?? skipReason(e.en, tr);
    if (reason) {
      invalid.push({ en: e.en, reason });
      missing.push(e);
    } else present[e.en] = tr;
  }
  return { missing, present, invalid };
}

/** The checks on top of the assembler's: the price and currency tokens compare exactly. */
function extraReason(english, translation) {
  if (typeof translation !== "string") return "empty";
  const a = (english.match(DOUBLE_BRACE) ?? []).sort().join("|");
  const b = (translation.match(DOUBLE_BRACE) ?? []).sort().join("|");
  return a === b ? null : "placeholders";
}

/**
 * Why a returned translation is not acceptable, or `null`. Same rules as the assembler, plus exact
 * `{{...}}` tokens.
 */
export function translationProblem(english, translation) {
  return extraReason(english, translation) ?? skipReason(english, translation);
}

/**
 * Checks one language's returned chunks against its todo list.
 * `todo`: `{ id: en }` the language was sent; `chunks`: the parsed `out/<lang>/chunk-NN.json` files
 * as `{ name, value }` (the base file `chunk-000.json` is not passed); `master`: the full list.
 * Returns `{ ok, translated, problems: [{ id, kind, en?, detail? }] }`.
 */
export function checkChunks(todo, chunks, master) {
  const problems = [];
  const seen = new Map();
  for (const { name, value } of chunks) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      problems.push({
        id: name,
        kind: "shape",
        detail: "chunk is not an object { id: translation }",
      });
      continue;
    }
    for (const [id, tr] of Object.entries(value)) {
      if (seen.has(id)) {
        problems.push({
          id,
          kind: "duplicate",
          en: master[id],
          detail: `${seen.get(id)} and ${name}`,
        });
        continue;
      }
      seen.set(id, name);
      if (!Object.hasOwn(master, id)) {
        problems.push({ id, kind: "unknown-id", detail: name });
        continue;
      }
      if (!Object.hasOwn(todo, id)) {
        problems.push({ id, kind: "not-requested", en: master[id], detail: name });
        continue;
      }
      const reason = translationProblem(master[id], tr);
      if (reason) problems.push({ id, kind: reason, en: master[id], detail: String(tr) });
    }
  }
  for (const [id, en] of Object.entries(todo))
    if (!seen.has(id)) problems.push({ id, kind: "missing", en });
  const bad = new Set(problems.map((p) => p.id));
  const translated = Object.keys(todo).filter((id) => seen.has(id) && !bad.has(id)).length;
  return { ok: problems.length === 0, translated, problems };
}

/** `--lang` to the run's folder names: `all` or empty is every language; a code or a folder is accepted. */
export function resolveLangs(list) {
  if (!list || list === "all") return Object.keys(LANGS);
  const out = [];
  for (const raw of list
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const folder = Object.keys(LANGS).find((f) => f === raw || LANGS[f] === raw.toLowerCase());
    if (!folder)
      throw new Error(`unknown language "${raw}" (known: ${Object.keys(LANGS).join(", ")})`);
    out.push(folder);
  }
  return out;
}

const LETTERS = /[A-Za-z]/;

/**
 * The reviewed allow-list of lowercase display words (`land-i18n-display-words.json`, an array of
 * `{ en, why }`). `translate()` treats a lowercase single word as an identifier (a slug, an id, a
 * class name) and leaves it out of the work list; the words listed here are prose on screen (the
 * "net" after an amount) and are exported. Exact text only: no pattern, no guess.
 */
export function loadDisplayWords(file = join(WEB, "scripts", "land-i18n-display-words.json")) {
  const list = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  if (!Array.isArray(list)) throw new Error(`${file} must be an array of { en, why }`);
  for (const w of list)
    if (
      !w ||
      typeof w.en !== "string" ||
      !LETTERS.test(w.en) ||
      typeof w.why !== "string" ||
      !w.why
    )
      throw new Error(`${file}: every entry needs a text with letters (en) and a reason (why)`);
  return new Set(list.map((w) => w.en));
}

/**
 * The listed display words found in a content value: `[{ text, path }]`. A field that
 * `isTechnical(key, text)` calls technical (a key such as `status` holding `net`) is never listed.
 */
export function collectDisplayWords(value, allow, isTechnical) {
  const found = [];
  const walk = (v, key, path) => {
    if (typeof v === "string") {
      if (allow.has(v) && !isTechnical(key, v)) found.push({ text: v, path });
    } else if (Array.isArray(v)) v.forEach((item, i) => walk(item, key, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, child] of Object.entries(v))
        if (k !== "titleMark") walk(child, k, path ? `${path}.${k}` : k);
  };
  walk(value, undefined, "");
  return found;
}

/**
 * Every translatable English string of the local snapshot: `[{ en, ctx }]` in reading order, one
 * entry per distinct text. Needs `--experimental-transform-types` (it loads the TypeScript content).
 */
export async function collectEnglish({ withMarks = false } = {}) {
  await import("../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs");
  const C = "../src/constants/marketing/content";
  const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
    `${C}/local.constant.ts`
  );
  const { translate, isTechnical } = await import(`${C}/translate.constant.ts`);
  const empty = { strings: {}, marks: {} };

  const targets = [];
  for (const docs of Object.values(LOCAL_DOCS))
    for (const doc of docs) targets.push([`${doc._type}-${doc.slug}`, doc]);
  targets.push(["navigation", LOCAL_NAVIGATION], ["siteSettings", LOCAL_SITE_SETTINGS]);

  const displayWords = loadDisplayWords();
  const seen = new Map();
  const add = (en, ctx) => {
    if (!seen.has(en)) seen.set(en, ctx);
  };
  // The path without array positions: `sections.hero.items.title`, a hint of where the text sits.
  const ctxOf = (id, path) => `${id} ${path.replace(/\[\d+\]/g, "")}`.trim();

  /** `titleMark` strings: `translate()` with an empty dictionary keeps them, so it does not list them. */
  const marks = (value, id) => {
    const walk = (v, path) => {
      if (Array.isArray(v)) return v.forEach((item, i) => walk(item, `${path}[${i}]`));
      if (!v || typeof v !== "object") return;
      for (const [k, child] of Object.entries(v)) {
        const p = path ? `${path}.${k}` : k;
        if (k === "titleMark" && typeof child === "string") {
          if (LETTERS.test(child) && !isTechnical(k, child)) add(child, ctxOf(id, p));
        } else walk(child, p);
      }
    };
    walk(value, "");
  };

  for (const [id, value] of targets) {
    for (const m of translate(value, empty).missing) add(m.text, ctxOf(id, m.path));
    for (const m of collectDisplayWords(value, displayWords, isTechnical))
      add(m.text, ctxOf(id, m.path));
    if (withMarks) marks(value, id);
  }
  return [...seen].map(([en, ctx]) => ({ en, ctx }));
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const chunkFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => /^chunk-\d+\.json$/.test(f))
        .sort()
    : [];

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function exportDelta() {
  const out = resolve(arg("out") ?? join(WEB, "..", "..", ".claude", "workflows-tmp", "i18n-site"));
  const langs = resolveLangs(arg("lang"));
  const entries = await collectEnglish({ withMarks: process.argv.includes("--marks") });
  const { master, idOf } = buildMaster(entries);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "master.json"), JSON.stringify(master, null, 1));

  const summary = { total: entries.length, languages: {} };
  for (const folder of langs) {
    const code = LANGS[folder];
    const file = join(WEB, "public", "i18n", `${code}.json`);
    const dict = existsSync(file) ? readJson(file) : { strings: {} };
    const { missing, present, invalid } = findMissing(entries, dict.strings ?? {});
    const todoDir = join(out, "todo", folder);
    const outDir = join(out, "out", folder);
    rmSync(todoDir, { recursive: true, force: true });
    mkdirSync(todoDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    // What the dictionary already has, so the assembler (which rebuilds the file from the chunks) keeps it.
    const base = {};
    for (const [en, tr] of Object.entries(present)) base[idOf.get(en)] = tr;
    writeFileSync(join(outDir, "chunk-000.json"), JSON.stringify(base));
    const parts = chunk(missing);
    parts.forEach((part, i) =>
      writeFileSync(
        join(todoDir, chunkName(i + 1)),
        JSON.stringify(
          part.map(({ en, ctx }) => ({ id: idOf.get(en), en, ctx })),
          null,
          1,
        ),
      ),
    );
    const stale =
      Object.keys(dict.strings ?? {}).length - Object.keys(present).length - invalid.length;
    summary.languages[code] = {
      folder,
      missing: missing.length,
      chunks: parts.length,
      present: Object.keys(present).length,
      invalidExisting: invalid.length,
      staleEntries: stale,
    };
    console.log(
      `${code.padEnd(8)} ${String(missing.length).padStart(5)} missing in ${parts.length} chunk(s); ${Object.keys(present).length} kept, ${invalid.length} invalid, ${stale} no longer on the site`,
    );
  }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(`${entries.length} English strings; run folder ${out}`);
}

function checkRun() {
  const run = resolve(arg("check"));
  const master = readJson(join(run, "master.json"));
  const langs = resolveLangs(arg("lang"));
  const report = {};
  let failed = false;
  for (const folder of langs) {
    const todoDir = join(run, "todo", folder);
    if (!existsSync(todoDir)) continue;
    const todo = {};
    for (const f of chunkFiles(todoDir))
      for (const e of readJson(join(todoDir, f))) todo[e.id] = e.en;
    if (!Object.keys(todo).length) continue;
    const outDir = join(run, "out", folder);
    const chunks = chunkFiles(outDir)
      .filter((f) => f !== "chunk-000.json")
      .map((f) => ({ name: f, value: readJson(join(outDir, f)) }));
    const r = checkChunks(todo, chunks, master);
    report[LANGS[folder]] = r;
    if (!r.ok) failed = true;
    const byKind = {};
    for (const p of r.problems) byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
    console.log(
      `${LANGS[folder].padEnd(8)} ${r.translated} / ${Object.keys(todo).length} ok ${r.ok ? "PASS" : `BLOCK ${JSON.stringify(byKind)}`}`,
    );
    for (const p of r.problems.slice(0, 20))
      console.log(
        `  ${p.kind} ${p.id} ${JSON.stringify(p.en ?? "")} ${p.detail ? `=> ${JSON.stringify(p.detail)}` : ""}`,
      );
    if (r.problems.length > 20) console.log(`  … ${r.problems.length - 20} more (use --report)`);
  }
  const file = arg("report");
  if (file) writeFileSync(file, JSON.stringify(report, null, 2));
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (arg("check")) checkRun();
  else await exportDelta();
}
