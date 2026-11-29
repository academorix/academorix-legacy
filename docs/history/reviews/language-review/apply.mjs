#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Applies a native reader's corrections from a reviewed sheet back into the repo.
 *
 *   node docs/history/reviews/language-review/apply.mjs <lang> <reviewed.csv> [<more.csv> ...]            # dry run
 *   node docs/history/reviews/language-review/apply.mjs <lang> <reviewed.csv> --write                      # change files
 *   node docs/history/reviews/language-review/apply.mjs ar sheets/ar/tier1-*.csv --reader "Name" --date 2026-12-01
 *
 * The sheet is the CSV that make.mjs wrote, with the reader's two columns filled in:
 *   "Verdict (OK / Fix)"  OK  or  Fix  (blank = not read yet; nothing is changed)
 *   "Suggested text"      the corrected text, for every Fix row
 *
 * What it does, row by row:
 *   OK   counts as read. Nothing changes.
 *   Fix  the Suggested text is checked, then written where the string lives:
 *          product key    packages/figentra/i18n/locales/<lang>.json  (or locales/beta/<code>.json)
 *          landing  land: apps/web/public/i18n/<code>.json            (looked up by the English text)
 *          deck:          apps/pitch/deck/content/academorix-sales.<lang>.json
 *          email:         packages/academorix/emails/src/**          (only when the old text is one literal in that file)
 *          <source>:      docs/history/reviews/language-review/extra/*.json   (brand kit, films)
 *        A Fix that cannot be applied safely is listed under MANUAL with the file to open. Nothing is guessed.
 *
 * Checks that STOP a row (it is listed under REJECTED and not written):
 *   - the Fix has no Suggested text, or the verdict is neither OK nor Fix
 *   - the placeholders differ from the English ({name}, {count, plural, ...})
 *   - the braces do not balance
 *   - Arabic: the brand written in Arabic script (Academorix stays Latin)
 * Checks that only WARN: digits that are not 0-9, a word the glossary says to avoid, a very long line,
 * a text over the sheet's "Character limit", an Arabic voice or film line with a possessive that has no
 * vowel marks, and a person placeholder next to a word that fixes the person's gender.
 *
 * --reader and --date print the record to enter in Ops (ACA-1385, ops-record-spec.md): who read what and
 * whether every row of the sheets they were given was marked. The reader's name is NEVER written to a file
 * in the repo.
 *
 * Exit code: 0 when nothing was rejected, 1 otherwise. A dry run writes nothing.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

import { HERE, LANGS, ROOT, bracesBalanced, icuArgs, parseCsv, readJson } from "./lib.mjs";
import { flagsFor } from "./risk.mjs";

// ---------------------------------------------------------------- args

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const value = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i < 0 ? null : argv[i + 1];
};
const VALUE_FLAGS = new Set(["reader", "date", "report"]);
const positional = argv.filter(
  (a, i) => !a.startsWith("--") && !VALUE_FLAGS.has((argv[i - 1] ?? "").replace(/^--/, "")),
);
const [lang, ...sheets] = positional;
const write = flag("write");

if (!lang || !LANGS[lang] || sheets.length === 0) {
  console.error(
    `Usage: node docs/history/reviews/language-review/apply.mjs <lang> <reviewed.csv>... [--write] [--reader "Name" --date YYYY-MM-DD]\n` +
      `Languages: ${Object.keys(LANGS).join(", ")}`,
  );
  process.exit(2);
}
const info = LANGS[lang];

// ---------------------------------------------------------------- read the sheets

const COL = {
  key: "Key",
  english: "English",
  current: "Current translation",
  where: "Where it appears",
  verdict: "Verdict (OK / Fix)",
  text: "Suggested text",
  note: "Reviewer note",
  tier: "Tier",
  risk: "Risk",
  limit: "Character limit",
};

const rows = [];
for (const file of sheets) {
  const table = parseCsv(readFileSync(file, "utf8"));
  const head = table[0];
  const idx = Object.fromEntries(Object.entries(COL).map(([k, h]) => [k, head.indexOf(h)]));
  for (const [k, i] of Object.entries(idx)) {
    if (i < 0 && ["key", "english", "current", "where", "verdict", "text"].includes(k)) {
      console.error(`${file}: the column "${COL[k]}" is missing. Use the CSV that make.mjs wrote.`);
      process.exit(2);
    }
  }
  for (const r of table.slice(1)) {
    rows.push({
      sheet: basename(file),
      key: r[idx.key],
      english: r[idx.english],
      current: r[idx.current],
      where: r[idx.where],
      verdict: (r[idx.verdict] ?? "").trim(),
      text: (r[idx.text] ?? "").trim(),
      tier: idx.tier >= 0 ? Number(r[idx.tier]) : null,
      risk: idx.risk >= 0 ? r[idx.risk] : null,
      limit: idx.limit >= 0 && r[idx.limit] ? Number(r[idx.limit]) : null,
    });
  }
}

// ---------------------------------------------------------------- targets

const catalogs = new Map(); // path -> { obj, text }
const loadJson = (path) => {
  if (!catalogs.has(path)) {
    const text = readFileSync(path, "utf8");
    catalogs.set(path, { obj: JSON.parse(text), text, original: text, dirty: false });
  }
  return catalogs.get(path);
};
const textFiles = new Map(); // path -> { text, dirty }
const loadText = (path) => {
  if (!textFiles.has(path)) textFiles.set(path, { text: readFileSync(path, "utf8"), dirty: false });
  return textFiles.get(path);
};
const reserialises = (obj, text) => JSON.stringify(obj, null, 2) + "\n" === text;

const LANDING = {
  ar: "ar",
  ru: "ru",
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
const landId = (english) => "land:" + createHash("sha1").update(english).digest("hex").slice(0, 10);
const countOf = (hay, needle) => (needle ? hay.split(needle).length - 1 : 0);

/** Replace one JSON string literal in a JSON text file when the old literal occurs exactly once. */
function replaceLiteral(path, oldText, newText) {
  const f = loadText(path);
  const oldLit = JSON.stringify(oldText);
  const oldEsc = oldLit.replace(
    // oxlint-disable-next-line no-control-regex
    /[^\x00-\x7F]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  for (const lit of [oldLit, oldEsc]) {
    const n = countOf(f.text, lit);
    if (n === 1) {
      f.text = f.text.replace(lit, () => JSON.stringify(newText));
      f.dirty = true;
      return { ok: true };
    }
    if (n > 1)
      return {
        ok: false,
        why: `the old text appears ${n} times in ${relative(ROOT, path)}; change it by hand`,
      };
  }
  return {
    ok: false,
    why: `the old text was not found in ${relative(ROOT, path)} (changed since the sheet was made?)`,
  };
}

/** Where a row's string lives and how to change it. Returns { ok, why?, file? }. */
function applyRow(row) {
  const { key, english, current, text } = row;
  if (key.startsWith("land:")) {
    const dict = join(ROOT, "apps", "web", "public", "i18n", `${LANDING[lang]}.json`);
    if (!existsSync(dict)) return { ok: false, why: `no landing dictionary for ${lang}` };
    if (landId(english) !== key)
      return { ok: false, why: "the English text does not match the key (sheet edited?)" };
    const f = loadJson(dict);
    if (!f.obj.strings || !(english in f.obj.strings))
      return { ok: false, why: "the English string is no longer in the dictionary", file: dict };
    if (f.obj.strings[english] !== current)
      return { ok: false, why: "the dictionary text changed since the sheet was made", file: dict };
    f.obj.strings[english] = text;
    f.dirty = true;
    return { ok: true, file: dict };
  }
  if (key.startsWith("deck:")) {
    const file = join(ROOT, "apps", "pitch", "deck", "content", `academorix-sales.${lang}.json`);
    if (!existsSync(file)) return { ok: false, why: `no sales deck in ${lang}` };
    const r = replaceLiteral(file, current, text);
    return { ...r, file };
  }
  if (key.startsWith("email:")) {
    const rel = (row.where.match(/email · (\S+)/) ?? [])[1];
    if (!rel) return { ok: false, why: "the sheet does not say which email file" };
    if (/built in code/.test(row.where))
      return { ok: false, why: `this text is built in code; open ${rel}`, file: join(ROOT, rel) };
    const file = join(ROOT, rel);
    const f = loadText(file);
    // The old text may be written as "..." or '...' or `...` in the source.
    const variants = [
      JSON.stringify(current),
      `'${current.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`,
      "`" + current.replace(/[`\\]/g, "\\$&").replace(/\$\{/g, "\\${") + "`",
    ];
    for (const v of variants) {
      const n = countOf(f.text, v);
      if (n === 1) {
        f.text = f.text.replace(v, () =>
          v[0] === "`"
            ? "`" + text.replace(/[`\\]/g, "\\$&").replace(/\$\{/g, "\\${") + "`"
            : JSON.stringify(text),
        );
        f.dirty = true;
        return { ok: true, file };
      }
      if (n > 1)
        return {
          ok: false,
          why: `the old text appears ${n} times in ${rel}; change it by hand`,
          file,
        };
    }
    return {
      ok: false,
      why: `the old text is not one plain literal in ${rel}; change it by hand`,
      file,
    };
  }
  if (key.includes(":")) {
    // Brand kit, films: docs/history/reviews/language-review/extra/*.json
    const source = key.slice(0, key.indexOf(":"));
    const rowKey = key.slice(key.indexOf(":") + 1);
    const dir = join(HERE, "extra");
    if (existsSync(dir)) {
      for (const name of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
        const path = join(dir, name);
        const f = loadJson(path);
        if (f.obj.source !== source) continue;
        const target = (f.obj.rows ?? []).find((x) => x.key === rowKey);
        if (!target) continue;
        if (target[lang] !== current)
          return { ok: false, why: "the extra file changed since the sheet was made", file: path };
        target[lang] = text;
        f.dirty = true;
        return { ok: true, file: path };
      }
    }
    return {
      ok: false,
      why: `no extra file holds "${key}"; the source of this string is outside the repo (see extra/README.md)`,
    };
  }
  // A product catalog key.
  const f = loadJson(info.file);
  if (!(key in f.obj))
    return { ok: false, why: "the key is no longer in the catalog", file: info.file };
  if (f.obj[key] !== current)
    return { ok: false, why: "the catalog text changed since the sheet was made", file: info.file };
  f.obj[key] = text;
  f.dirty = true;
  return { ok: true, file: info.file };
}

// ---------------------------------------------------------------- checks

const termsFile = existsSync(join(HERE, "terms.json"))
  ? readJson(join(HERE, "terms.json")).terms
  : [];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const terms = termsFile.map((t) => ({
  ...t,
  wordRe: new RegExp(`\\b(${t.forms.map(esc).join("|")})\\b`, "i"),
}));

/** `reject` stops the row; `warn` is shown with it. */
/** A row from an extra/*.json source marked `voice` (film and voice scripts are read aloud). */
function isVoice(key) {
  const at = key.indexOf(":");
  if (at < 0) return false;
  const source = key.slice(0, at);
  if (["email", "deck", "land"].includes(source)) return false;
  const dir = join(HERE, "extra");
  if (!existsSync(dir)) return false;
  for (const name of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const doc = loadJson(join(dir, name)).obj;
    if (doc.source !== source) continue;
    const r = (doc.rows ?? []).find((x) => x.key === key.slice(at + 1));
    return !!(doc.voice || r?.voice);
  }
  return false;
}

function check(row) {
  const reject = [];
  const warn = [];
  const { english, text } = row;
  const a = icuArgs(english);
  const b = icuArgs(text);
  const missing = [...a].filter((x) => !b.has(x));
  const extra = [...b].filter((x) => !a.has(x));
  if (missing.length) reject.push(`placeholder missing: ${missing.map((x) => `{${x}}`).join(" ")}`);
  if (extra.length)
    reject.push(`placeholder not in English: ${extra.map((x) => `{${x}}`).join(" ")}`);
  if (!bracesBalanced(text)) reject.push("braces do not balance");
  const flags = flagsFor({
    lang,
    key: row.key.includes(":") ? null : row.key,
    en: english,
    tr: text,
    allowIdentical: new Set(),
    terms,
    ruMajority: null,
    limit: row.limit,
    voice: lang === "ar" && isVoice(row.key),
  });
  for (const f of flags) {
    if (f === "brand-in-arabic-script")
      reject.push("the brand is written in Arabic script; Academorix stays Latin");
    else if (f === "non-western-digits") warn.push("digits that are not 0-9");
    else if (f.startsWith("avoid:")) warn.push(`glossary says avoid (${f.slice(6)})`);
    else if (f === "long") warn.push("much longer than the English");
    else if (f === "over-limit") warn.push(`over the ${row.limit}-character limit`);
    else if (f === "vowels-possessive")
      warn.push("a possessive with no vowel marks: mark every vowel before recording");
    else if (f === "gender-agreement")
      warn.push(
        "a word fixes the person's gender: check it reads right whatever the person's gender",
      );
  }
  return { reject, warn };
}

// ---------------------------------------------------------------- run

const out = { ok: 0, fixed: [], unread: 0, manual: [], rejected: [], warned: [] };
const seen = new Set();
for (const row of rows) {
  if (!row.key) continue;
  if (seen.has(row.key)) {
    out.rejected.push({ row, why: ["the key is in the sheets twice"] });
    continue;
  }
  seen.add(row.key);
  const v = row.verdict.toLowerCase();
  if (v === "") {
    out.unread++;
    continue;
  }
  if (v === "ok") {
    out.ok++;
    continue;
  }
  if (v !== "fix") {
    out.rejected.push({ row, why: [`the verdict is "${row.verdict}": write OK or Fix`] });
    continue;
  }
  if (!row.text) {
    out.rejected.push({ row, why: ["Fix with no Suggested text"] });
    continue;
  }
  if (row.text === row.current) {
    out.rejected.push({
      row,
      why: ["the Suggested text equals the current text: mark OK, or change it"],
    });
    continue;
  }
  const c = check(row);
  if (c.reject.length) {
    out.rejected.push({ row, why: c.reject });
    continue;
  }
  const r = applyRow(row);
  if (!r.ok) {
    out.manual.push({ row, why: r.why, file: r.file ? relative(ROOT, r.file) : null });
    continue;
  }
  out.fixed.push({ row, file: relative(ROOT, r.file) });
  if (c.warn.length) out.warned.push({ row, warn: c.warn });
}

// Write the changed files (a JSON catalog only when it reserialises exactly as the repo writes it).
const changed = [];
for (const [path, f] of catalogs) {
  if (!f.dirty) continue;
  const text = JSON.stringify(f.obj, null, 2) + "\n";
  if (!reserialises(JSON.parse(f.original), f.original)) {
    console.error(
      `NOTE ${relative(ROOT, path)} is not written in the standard format; its fixes are listed under MANUAL.`,
    );
    for (const x of out.fixed.filter((y) => resolveFile(y.file) === path))
      out.manual.push({
        row: x.row,
        why: "the file format is not standard; change it by hand",
        file: x.file,
      });
    out.fixed = out.fixed.filter((y) => resolveFile(y.file) !== path);
    continue;
  }
  changed.push([path, text]);
}
for (const [path, f] of textFiles) if (f.dirty) changed.push([path, f.text]);
function resolveFile(rel) {
  return join(ROOT, rel);
}
if (write) for (const [path, text] of changed) writeFileSync(path, text);

// ---------------------------------------------------------------- report

const short = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const L = [];
L.push(
  `# Applying the ${info.name} review (${lang}) ${write ? "(written)" : "(dry run: nothing written)"}`,
  "",
);
L.push(`Sheets read: ${sheets.map((s) => basename(s)).join(", ")}  ·  rows: ${rows.length}`, "");
L.push("| Result | Rows |", "| --- | ---: |");
L.push(
  `| OK (read, no change) | ${out.ok} |`,
  `| Fix applied${write ? "" : " (would apply)"} | ${out.fixed.length} |`,
  `| MANUAL (fix needs a person) | ${out.manual.length} |`,
  `| REJECTED (check failed) | ${out.rejected.length} |`,
  `| Not read yet (verdict blank) | ${out.unread} |`,
  "",
);
if (changed.length)
  L.push(
    "Files " +
      (write ? "changed" : "that would change") +
      ": " +
      changed.map(([p]) => "`" + relative(ROOT, p) + "`").join(", "),
    "",
  );
const section = (title, items, line) => {
  if (!items.length) return;
  L.push(`## ${title}`, "");
  for (const it of items.slice(0, 200)) L.push(line(it));
  if (items.length > 200) L.push(`... and ${items.length - 200} more`);
  L.push("");
};
section(
  "REJECTED: fix these in the sheet and run again",
  out.rejected,
  (x) => `- \`${x.row.key}\` (${x.row.sheet}): ${x.why.join("; ")}`,
);
section(
  "MANUAL: apply by hand",
  out.manual,
  (x) =>
    `- \`${x.row.key}\`: ${x.why}${x.file ? ` — \`${x.file}\`` : ""}\n  - now: ${short(x.row.current)}\n  - fix: ${short(x.row.text)}`,
);
section(
  "WARN: applied, but look again",
  out.warned,
  (x) => `- \`${x.row.key}\`: ${x.warn.join("; ")}`,
);
section("FIXED", out.fixed, (x) => `- \`${x.row.key}\` → \`${x.file}\``);
const report = L.join("\n");
console.log(report);
if (value("report")) writeFileSync(value("report"), report + "\n");

// The record for Ops: counts and scope, never the reader's name in a file.
if (value("reader") || value("date")) {
  const complete = out.unread === 0 && out.rejected.length === 0;
  const tiers = [...new Set(rows.map((r) => r.tier).filter((t) => t != null))].sort();
  const risks = [...new Set(rows.map((r) => r.risk).filter(Boolean))].sort();
  console.log(
    "\n## Record to enter in Ops (Language reads). The reader's name goes in Ops, not in this repo.\n",
  );
  console.log(
    JSON.stringify(
      {
        language: lang,
        reader: value("reader") ?? "TO ENTER",
        readOn: value("date") ?? "TO ENTER",
        sheets: sheets.map((s) => basename(s)),
        tiers,
        risks,
        rowsInSheets: rows.length,
        ok: out.ok,
        fixed: out.fixed.length,
        manualOpen: out.manual.length,
        rejected: out.rejected.length,
        notRead: out.unread,
        everyRowMarked: complete,
        verdict: !complete
          ? "incomplete"
          : out.fixed.length || out.manual.length
            ? "approved-with-corrections"
            : "approved",
      },
      null,
      2,
    ),
  );
}
process.exit(out.rejected.length ? 1 : 0);
