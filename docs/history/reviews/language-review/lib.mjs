// Shared helpers for the language-review tools (make.mjs, apply.mjs).
// No dependencies. Node 20+.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "..", "..", "..", "..");
export const HERE = here;
export const LOCALES = join(ROOT, "packages", "figentra", "i18n", "locales");

/** Languages in scope. `file` is the catalog; `beta` says whether it sits in locales/beta. */
export const LANGS = {
  ar: { name: "Arabic", file: join(LOCALES, "ar.json"), dir: "rtl", issue: "ACA-120" },
  ru: { name: "Russian", file: join(LOCALES, "ru.json"), dir: "ltr", issue: "ACA-480" },
  hi: { name: "Hindi", file: join(LOCALES, "beta", "hi.json"), dir: "ltr", issue: "ACA-1385" },
  ur: { name: "Urdu", file: join(LOCALES, "beta", "ur.json"), dir: "rtl", issue: "ACA-1385" },
  bn: { name: "Bengali", file: join(LOCALES, "beta", "bn.json"), dir: "ltr", issue: "ACA-1385" },
  ml: { name: "Malayalam", file: join(LOCALES, "beta", "ml.json"), dir: "ltr", issue: "ACA-1385" },
  fil: { name: "Filipino", file: join(LOCALES, "beta", "fil.json"), dir: "ltr", issue: "ACA-1385" },
  fa: { name: "Persian", file: join(LOCALES, "beta", "fa.json"), dir: "rtl", issue: "ACA-1385" },
  "zh-Hans": {
    name: "Chinese (Simplified)",
    file: join(LOCALES, "beta", "zh-Hans.json"),
    dir: "ltr",
    issue: "ACA-1385",
  },
  fr: { name: "French", file: join(LOCALES, "beta", "fr.json"), dir: "ltr", issue: "ACA-1385" },
  es: { name: "Spanish", file: join(LOCALES, "beta", "es.json"), dir: "ltr", issue: "ACA-1385" },
  "pt-BR": {
    name: "Portuguese (Brazil)",
    file: join(LOCALES, "beta", "pt-BR.json"),
    dir: "ltr",
    issue: "ACA-1385",
  },
  de: { name: "German", file: join(LOCALES, "beta", "de.json"), dir: "ltr", issue: "ACA-1385" },
  tr: { name: "Turkish", file: join(LOCALES, "beta", "tr.json"), dir: "ltr", issue: "ACA-1385" },
};

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
export const writeJsonText = (obj) => JSON.stringify(obj, null, 2) + "\n";

export function loadCatalogs(lang) {
  const en = readJson(join(LOCALES, "en.json"));
  const info = LANGS[lang];
  if (!info) throw new Error(`Unknown language "${lang}". Known: ${Object.keys(LANGS).join(", ")}`);
  const tr = readJson(info.file);
  return { en, tr, info };
}

// ---------------------------------------------------------------- CSV

const needsQuote = /[",\r\n]/;
export const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return needsQuote.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** UTF-8 with a BOM, so Excel and Numbers open Arabic, Cyrillic and Indic text correctly. */
export const toCsv = (header, rows) =>
  "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** RFC 4180 parser. Returns an array of rows (arrays of strings). */
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- ICU helpers

/**
 * The argument names a message uses: {name}, {n, plural, ...}, {x, select, ...}. Names inside the
 * branches of plural/select count too. `#` is not an argument.
 */
export function icuArgs(msg) {
  const out = new Set();
  const re = /\{\s*([A-Za-z_][\w.]*)\s*(?=[,}])/g;
  let m;
  while ((m = re.exec(msg))) out.add(m[1]);
  return out;
}

/** Braces balance and nothing is left open. Cheap, not a full ICU parse (check.mjs does that). */
export function bracesBalanced(msg) {
  let d = 0;
  const inQuote = false;
  for (let i = 0; i < msg.length; i++) {
    const c = msg[i];
    if (c === "'" && (msg[i + 1] === "{" || msg[i + 1] === "}")) {
      i++;
      continue;
    }
    if (c === "{") d++;
    else if (c === "}") {
      d--;
      if (d < 0) return false;
    }
  }
  return d === 0 && !inQuote;
}

/** The text a person reads, with ICU syntax and placeholders removed (for script checks). */
export function readableText(msg) {
  let s = msg;
  // {n, plural, one {...} other {...}} -> keep only the branch texts
  s = s.replace(/\{\s*[A-Za-z_][\w.]*\s*,\s*(plural|select|selectordinal)\s*,/g, "{");
  s = s.replace(/(?:^|[\s{}])(?:zero|one|two|few|many|other|=\d+)\s*\{/g, " {");
  s = s.replace(/\{\s*[A-Za-z_][\w.]*\s*(?:,\s*[A-Za-z]+(?:\s*,\s*[^}]*)?)?\}/g, " ");
  s = s.replace(/[{}#]/g, " ");
  // HTML-ish tags and URLs
  s = s.replace(/<[^>]+>/g, " ").replace(/https?:\/\/\S+/g, " ");
  return s;
}

// ---------------------------------------------------------------- file walk

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".turbo",
  ".open-next",
  "locales",
  "coverage",
  "generated",
  "out",
]);
export function walk(dir, exts, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith(".") && e.name !== ".") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(p, exts, out);
    } else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

/**
 * Where each catalog key is used: key -> up to two repo-relative files. Static string literals
 * only; a key built at run time has no entry (the sheet leaves "where" blank for it).
 */
export function keyUsage(keys) {
  const wanted = new Set(keys);
  const usage = new Map();
  const roots = ["apps", "packages"].map((d) => join(ROOT, d));
  const files = roots.flatMap((r) => walk(r, [".ts", ".tsx"]));
  const re = /["'`]([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)["'`]/g;
  for (const f of files) {
    if (/\.(test|spec)\.tsx?$/.test(f)) continue;
    let text;
    try {
      if (statSync(f).size > 600_000) continue;
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      const k = m[1];
      if (!wanted.has(k)) continue;
      const rel = relative(ROOT, f);
      const cur = usage.get(k);
      if (!cur) usage.set(k, [rel]);
      else if (cur.length < 2 && !cur.includes(rel)) cur.push(rel);
    }
  }
  return usage;
}

export { existsSync, readdirSync, statSync, readFileSync, join, relative };
