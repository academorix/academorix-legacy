/*
 * Shared helpers for the native-read sheets (ACA-1381, ACA-1384, ACA-1425).
 * Plain Node, no installs: node docs/history/reviews/<topic>/make.mjs
 *
 * What is here: the language list, catalog and dictionary readers, a CSV writer and reader, the
 * glossary hints, the automatic pre-checks (flags), and a "where does this string show" index.
 * Nothing here invents text. A value that is not in the repo is left empty and flagged MISSING.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..", "..", "..", "..");
export const I18N = join(ROOT, "packages", "figentra", "i18n", "locales");
export const DICT = join(ROOT, "apps", "web", "public", "i18n");

/**
 * The fourteen languages that are not English, in reading order: Arabic and Russian first, then
 * Hindi and Urdu, then the other ten (owner rule, ACA-1381 comment of 26 Nov).
 * `dict` is the file name of the landing dictionary; `catalog` is the app catalog file.
 * `script`, `dir` and `beta` follow `apps/web/lib/i18n/locale.ts` (LOCALE_META).
 */
export const LANGS = [
  {
    code: "ar",
    wave: 1,
    name: "Arabic",
    native: "العربية",
    dir: "rtl",
    script: "Arabic",
    beta: false,
    dict: "ar",
    catalog: "ar.json",
  },
  {
    code: "ru",
    wave: 1,
    name: "Russian",
    native: "Русский",
    dir: "ltr",
    script: "Cyrillic",
    beta: true,
    dict: "ru",
    catalog: "ru.json",
  },
  {
    code: "hi",
    wave: 2,
    name: "Hindi",
    native: "हिन्दी",
    dir: "ltr",
    script: "Devanagari",
    beta: true,
    dict: "hi",
    catalog: "beta/hi.json",
  },
  {
    code: "ur",
    wave: 2,
    name: "Urdu",
    native: "اردو",
    dir: "rtl",
    script: "Arabic (Urdu)",
    beta: true,
    dict: "ur",
    catalog: "beta/ur.json",
  },
  {
    code: "bn",
    wave: 3,
    name: "Bengali",
    native: "বাংলা",
    dir: "ltr",
    script: "Bengali",
    beta: true,
    dict: "bn",
    catalog: "beta/bn.json",
  },
  {
    code: "ml",
    wave: 3,
    name: "Malayalam",
    native: "മലയാളം",
    dir: "ltr",
    script: "Malayalam",
    beta: true,
    dict: "ml",
    catalog: "beta/ml.json",
  },
  {
    code: "fil",
    wave: 3,
    name: "Filipino",
    native: "Filipino",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "fil",
    catalog: "beta/fil.json",
  },
  {
    code: "fa",
    wave: 3,
    name: "Persian",
    native: "فارسی",
    dir: "rtl",
    script: "Arabic (Persian)",
    beta: true,
    dict: "fa",
    catalog: "beta/fa.json",
  },
  {
    code: "zh-Hans",
    wave: 3,
    name: "Chinese (Simplified)",
    native: "简体中文",
    dir: "ltr",
    script: "Han",
    beta: true,
    dict: "zh-hans",
    catalog: "beta/zh-Hans.json",
  },
  {
    code: "fr",
    wave: 3,
    name: "French",
    native: "Français",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "fr",
    catalog: "beta/fr.json",
  },
  {
    code: "es",
    wave: 3,
    name: "Spanish",
    native: "Español",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "es",
    catalog: "beta/es.json",
  },
  {
    code: "pt-BR",
    wave: 3,
    name: "Portuguese (Brazil)",
    native: "Português (Brasil)",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "pt-br",
    catalog: "beta/pt-BR.json",
  },
  {
    code: "de",
    wave: 3,
    name: "German",
    native: "Deutsch",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "de",
    catalog: "beta/de.json",
  },
  {
    code: "tr",
    wave: 3,
    name: "Turkish",
    native: "Türkçe",
    dir: "ltr",
    script: "Latin",
    beta: true,
    dict: "tr",
    catalog: "beta/tr.json",
  },
];

export function arg(name, argv = process.argv) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? (argv[i + 1] ?? true) : undefined;
}

/** `--lang ar,ru` or `--lang all` (default) to a list of language records. */
export function pickLangs(argv = process.argv) {
  const v = arg("lang", argv);
  if (!v || v === "all" || v === true) return LANGS;
  const want = String(v)
    .split(",")
    .map((s) => s.toLowerCase());
  const out = LANGS.filter((l) => want.includes(l.code.toLowerCase()) || want.includes(l.dict));
  if (!out.length) throw new Error(`no language matches ${v}`);
  return out;
}

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/** The flat app catalog (dotted key to string) of a language, or `{}` when the file is absent. */
export function loadCatalog(code) {
  if (code === "en") return readJson(join(I18N, "en.json"));
  const lang = LANGS.find((l) => l.code === code);
  const p = join(I18N, lang.catalog);
  return existsSync(p) ? readJson(p) : {};
}

/** The landing dictionary of a language: `{ English: translation }`. */
export function loadDictionary(lang) {
  const p = join(DICT, `${lang.dict}.json`);
  return existsSync(p) ? (readJson(p).strings ?? {}) : {};
}

/** The id the translation tooling gives an English string (`land-i18n-missing.mjs` `stringId`). */
export const stringId = (english) =>
  `s${createHash("sha1").update(english).digest("hex").slice(0, 10)}`;

/* ------------------------------------------------------------------ CSV */

const needsQuote = /[",\r\n]/;
const cell = (v) => {
  const s = v == null ? "" : String(v);
  return needsQuote.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV text with a UTF-8 byte-order mark, so Excel and Numbers open Arabic, Urdu and Hindi correctly. */
export function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(",")];
  for (const r of rows) lines.push(headers.map((h) => cell(r[h])).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** RFC 4180 reader (quotes, doubled quotes, newlines inside cells). Returns `[{ header: value }]`. */
export function parseCsv(text) {
  const src = text.replace(/^﻿/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

/* ----------------------------------------------------------- pre-checks */

const NON_LATIN_DIGITS = /[٠-٩۰-۹०-९০-৯൦-൯０-９]/;
const DOUBLE_BRACE = /\{\{[^}]*\}\}/g;
/** Names of ICU / simple placeholders: `{name}`, `{n, plural, ...}`. */
const placeholderNames = (s) =>
  [
    ...new Set(
      [...s.replace(DOUBLE_BRACE, "").matchAll(/\{\s*([A-Za-z_]\w*)\s*[,}]/g)].map((m) => m[1]),
    ),
  ]
    .sort()
    .join("|");
const tokens = (s, re) => (s.match(re) ?? []).sort().join("|");
const latinNumbers = (s) => tokens(s, /\d[\d,.]*/g);

/**
 * The automatic pre-checks of one string pair. A flag is a hint for the reader, not a verdict.
 *   MISSING       no translation in the repo yet (to be translated first, then read)
 *   SAME          identical to the English (fine for a brand or a code, otherwise untranslated)
 *   PLACEHOLDER   {names} or {{price:KEY}} tokens differ from the English
 *   TAGS          markup or links differ
 *   NUMBERS       digits differ from the English
 *   DIGITS        non-Latin digits (the landing rule is Latin digits only)
 * `opts.allowNativeDigits` is for the app consent text, which uses Arabic-Indic digits on purpose.
 */
export function flagsFor(en, tr, opts = {}) {
  if (tr == null || !String(tr).trim()) return "MISSING";
  const f = [];
  if (tr === en && /[A-Za-z]{4,}/.test(en) && !/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(en)) f.push("SAME");
  if (
    placeholderNames(en) !== placeholderNames(tr) ||
    tokens(en, DOUBLE_BRACE) !== tokens(tr, DOUBLE_BRACE)
  )
    f.push("PLACEHOLDER");
  const markup = /<\/?[a-z][^>]*>|https?:\/\/\S+/gi;
  if (tokens(en, markup) !== tokens(tr, markup)) f.push("TAGS");
  if (!opts.allowNativeDigits) {
    if (latinNumbers(en) !== latinNumbers(tr)) f.push("NUMBERS");
    if (NON_LATIN_DIGITS.test(tr)) f.push("DIGITS");
  }
  return f.join(" ");
}

/* ------------------------------------------------------------- glossary */

export const GLOSSARY = readJson(join(HERE, "glossary.json"));

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const compiled = [
  ...GLOSSARY.keep.map((k) => ({
    kind: "keep",
    id: k.en,
    re: new RegExp(`(?<![\\w])${esc(k.en)}(?![\\w])`, "i"),
    entry: k,
  })),
  ...GLOSSARY.terms.map((t) => ({
    kind: "term",
    id: t.en,
    re: new RegExp(`(?<![\\w-])(?:${t.forms.map(esc).join("|")})(?![\\w-])`, "i"),
    entry: t,
  })),
];

/**
 * Which values the app catalog of `code` uses for a one-word English term (the most common
 * translation of a catalog value that is exactly that word). Gives the reader something factual
 * to check when the glossary has no approved word for the language.
 */
export function seenTerms(code, catalog, en) {
  const out = {};
  const countBy = new Map();
  const wanted = new Map();
  for (const t of GLOSSARY.terms) for (const f of t.forms) wanted.set(f.toLowerCase(), t.en);
  for (const [k, v] of Object.entries(en)) {
    const term = wanted.get(String(v).trim().toLowerCase());
    if (!term || catalog[k] == null || catalog[k] === v) continue;
    const m = countBy.get(term) ?? new Map();
    m.set(catalog[k], (m.get(catalog[k]) ?? 0) + 1);
    countBy.set(term, m);
  }
  for (const [term, m] of countBy) {
    const [best, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    out[term] = { word: best, n };
  }
  return out;
}

/** The glossary hint for one English string in one language ("" when nothing applies). */
export function hintFor(english, code, seen = {}) {
  const parts = [];
  const hit = compiled.filter((c) => c.re.test(english));
  const keepHits = hit.filter((c) => c.kind === "keep");
  for (const c of hit) {
    if (c.kind === "keep") {
      // "Academorix AI" already covers "Academorix"
      if (keepHits.some((o) => o !== c && o.id.length > c.id.length && o.id.includes(c.id)))
        continue;
      parts.push(`${c.entry.en}: keep as is`);
      continue;
    }
    const word = c.entry[code === "ar" || code === "ru" ? code : "_"];
    if (word) parts.push(`${c.entry.en}: ${word}`);
    else if (seen[c.entry.en])
      parts.push(`${c.entry.en}: app uses ${seen[c.entry.en].word} (x${seen[c.entry.en].n})`);
  }
  return parts.join(" | ");
}

/* ------------------------------------------------------ source locators */

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".") || name === "generated") continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const LITERAL = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$\n]|\\.)*)`/g;
function unescapeLiteral(s) {
  try {
    return JSON.parse(`"${s.replace(/"/g, '\\"').replace(/\\'/g, "'").replace(/\\`/g, "`")}"`);
  } catch {
    return s;
  }
}

/**
 * Map of every plain string literal in the .ts / .tsx files under `dirs` to the first file that
 * holds it (path relative to the repo root). Good enough to say "this English text lives in
 * apps/web/lib/marketing/content/docs/land/home.ts".
 */
export function literalIndex(dirs) {
  const map = new Map();
  for (const d of dirs) {
    for (const file of walk(d)) {
      const rel = relative(ROOT, file);
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(LITERAL)) {
        const raw = m[1] ?? m[2] ?? m[3];
        if (!raw || raw.length < 3) continue;
        const s = unescapeLiteral(raw);
        if (!map.has(s)) map.set(s, rel);
      }
    }
  }
  return map;
}

/**
 * Map of catalog keys to the file that uses them: exact string literals, plus template prefixes
 * such as `console.website.kind.${kind}` (matched by the longest prefix).
 */
export function keyUsageIndex(dirs) {
  const exact = new Map();
  const prefixes = new Map();
  const keyLike = /["'`]((?:[a-z][A-Za-z0-9_-]*\.)+[A-Za-z0-9_-]+)["'`]/g;
  const templ = /`((?:[a-z][A-Za-z0-9_-]*\.)+)\$\{/g;
  for (const d of dirs) {
    for (const file of walk(d)) {
      const rel = relative(ROOT, file);
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(keyLike)) if (!exact.has(m[1])) exact.set(m[1], rel);
      for (const m of text.matchAll(templ)) if (!prefixes.has(m[1])) prefixes.set(m[1], rel);
    }
  }
  const sorted = [...prefixes.keys()].sort((a, b) => b.length - a.length);
  return (key) => {
    if (exact.has(key)) return exact.get(key);
    const p = sorted.find((x) => key.startsWith(x));
    return p ? prefixes.get(p) : "";
  };
}

/* --------------------------------------------------------------- output */

/** One-line summary counts, printed by every make.mjs. */
export function tally(rows, flagKey = "flags") {
  const c = {
    rows: rows.length,
    missing: 0,
    same: 0,
    placeholder: 0,
    tags: 0,
    numbers: 0,
    digits: 0,
  };
  for (const r of rows) {
    const f = r[flagKey] ?? "";
    if (f.includes("MISSING")) c.missing++;
    if (f.includes("SAME")) c.same++;
    if (f.includes("PLACEHOLDER")) c.placeholder++;
    if (f.includes("TAGS")) c.tags++;
    if (f.includes("NUMBERS")) c.numbers++;
    if (f.includes("DIGITS")) c.digits++;
  }
  return c;
}

/* ------------------------------------------------------- returned sheets */

/**
 * Reads a returned sheet (a CSV the reader marked) and returns the counts and the fixes.
 * A row is read as: verdict "OK" (or empty and a filled "change to": counts as Fix), "Fix".
 * `fixes` is `{ id: "change to" }` for every row marked Fix with a non-empty "change to".
 */
export function readReturned(
  csvText,
  { idCol = "id", verdictCol = "OK / Fix", toCol = "change to" } = {},
) {
  const rows = parseCsv(csvText);
  const out = { rows: rows.length, ok: 0, fix: 0, open: 0, fixes: {}, fixWithoutText: [] };
  for (const r of rows) {
    const v = (r[verdictCol] ?? "").trim().toLowerCase();
    const to = (r[toCol] ?? "").trim();
    if (v === "fix" || (!v && to)) {
      out.fix++;
      if (to) out.fixes[r[idCol]] = to;
      else out.fixWithoutText.push(r[idCol]);
    } else if (v === "ok") out.ok++;
    else out.open++;
  }
  return out;
}
