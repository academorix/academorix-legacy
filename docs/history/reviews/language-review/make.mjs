#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Builds the native-read review sheets and glossaries from the real catalogs.
 *
 *   node docs/history/reviews/language-review/make.mjs                      # ar + ru, tiers 1-2 (default), all surfaces
 *   node docs/history/reviews/language-review/make.mjs --lang ar,ru --tiers 1,2,3,4
 *   node docs/history/reviews/language-review/make.mjs --beta               # the twelve Beta languages
 *   node docs/history/reviews/language-review/make.mjs --lang fr --surfaces product
 *   node docs/history/reviews/language-review/make.mjs --check              # list what would change; write nothing
 *   node docs/history/reviews/language-review/make.mjs --beta --risks medical,safeguarding,consent,payment
 *                                                                   # one priority.csv per language: only those risks, any tier
 *
 * Sources (all read-only):
 *   product   packages/figentra/i18n/locales/en.json + ar.json + ru.json, locales/beta/<code>.json
 *   email     packages/academorix/emails/src/emails/*.tsx   (en / ar / ru side by side; ar and ru only)
 *   deck      apps/pitch/deck/content/academorix-sales.{en,ar,ru}.json            (ar and ru only)
 *   landing   apps/web/public/i18n/<code>.json                                    (exact-string dictionaries)
 *   extra     docs/history/reviews/language-review/extra/*.json  (brand kit, films: see extra/README.md)
 *
 * Output: docs/history/reviews/language-review/sheets/<code>/tierN-*.csv, glossary-<code>.md, SUMMARY.md.
 * Every row carries the screen it appears on, a screenshot link where one exists (deck slide, email
 * preview, shots.json, an extra row's `shot`) and a character limit (risk.mjs `charLimit`).
 * Same input gives the same output: no dates, no random order.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { HERE, LANGS, ROOT, loadCatalogs, readJson, toCsv, keyUsage, walk } from "./lib.mjs";
import { charLimit, classify, flagsFor, ruRegister, TIER_FILES } from "./risk.mjs";

// ---------------------------------------------------------------- args

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? dflt : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true;
};
const BETA = Object.keys(LANGS).filter((l) => l !== "ar" && l !== "ru");
let langs = opt("lang", null)
  ? String(opt("lang")).split(",")
  : opt("beta", false)
    ? BETA
    : ["ar", "ru"];
if (opt("all", false)) langs = Object.keys(LANGS);
const tiers = String(opt("tiers", "1,2")).split(",").map(Number);
const surfaces = new Set(String(opt("surfaces", "product,email,deck,landing,extra")).split(","));
const risksOpt = opt("risks", null);
const risksOnly = risksOpt ? new Set(String(risksOpt).split(",")) : null;
const outDir = opt("out", join(HERE, "sheets"));
const checkOnly = !!opt("check", false);

// ---------------------------------------------------------------- glossary terms

const termsFile = readJson(join(HERE, "terms.json")).terms;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const terms = termsFile.map((t) => ({
  ...t,
  wordRe: new RegExp(`\\b(${t.forms.map(esc).join("|")})\\b`, "i"),
}));

const config = readJson(join(ROOT, "packages", "figentra", "i18n", "check.config.json"));
const allowIdentical = new Set(config.allowIdentical ?? []);

/** How each language writes each term today: exact-English catalog entries, counted. */
function usageOfTerms(en, tr) {
  const byEnglish = new Map();
  for (const [k, v] of Object.entries(en)) {
    const e = v.trim().toLowerCase();
    if (!byEnglish.has(e)) byEnglish.set(e, []);
    byEnglish.get(e).push(k);
  }
  const out = new Map();
  for (const t of terms) {
    const forms = t.forms.map((f) => {
      const counts = new Map();
      for (const k of byEnglish.get(f.toLowerCase()) ?? []) {
        if (tr[k] == null) continue;
        const s = tr[k].trim();
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
      const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      return { form: f, ranked };
    });
    out.set(t.term, forms);
  }
  return out;
}

const hintFor = (lang, english, usage) => {
  const hints = [];
  for (const t of terms) {
    if (!t.wordRe.test(english)) continue;
    const fixed = t.fixed?.[lang];
    const top = usage.get(t.term)?.find((f) => f.ranked.length)?.ranked[0]?.[0];
    const val = fixed ?? top;
    if (val) hints.push(`${t.term} = ${val}${fixed ? " (decided)" : ""}`);
    if (hints.length === 3) break;
  }
  return hints.join("; ");
};

// ---------------------------------------------------------------- email extractor

function skipString(t, i) {
  const q = t[i];
  i++;
  while (i < t.length) {
    if (t[i] === "\\") {
      i += 2;
      continue;
    }
    if (q === "`" && t[i] === "$" && t[i + 1] === "{") {
      i = skipBraces(t, i + 1);
      continue;
    }
    if (t[i] === q) return i + 1;
    i++;
  }
  return i;
}
function skipBraces(t, i) {
  let d = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(t, i);
      continue;
    }
    if (c === "/" && t[i + 1] === "/") {
      const n = t.indexOf("\n", i);
      i = n < 0 ? t.length : n;
      continue;
    }
    if (c === "/" && t[i + 1] === "*") {
      i = t.indexOf("*/", i) + 2;
      continue;
    }
    if (c === "{") d++;
    else if (c === "}") {
      d--;
      if (d === 0) return i + 1;
    }
    i++;
  }
  return i;
}
/** End of a value: the index of the `,` or `}` that closes it at depth 0. */
function valueEnd(t, i) {
  let d = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(t, i);
      continue;
    }
    if (c === "/" && t[i + 1] === "/") {
      const n = t.indexOf("\n", i);
      i = n < 0 ? t.length : n;
      continue;
    }
    if (c === "/" && t[i + 1] === "*") {
      i = t.indexOf("*/", i) + 2;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") {
      if (d === 0) return i;
      d--;
    } else if (c === "," && d === 0) return i;
    i++;
  }
  return i;
}
/** `{ key: value, ... }` starting at `{`: returns [[key, valueSource], ...]. */
function parseObject(t, i) {
  const end = skipBraces(t, i);
  const entries = [];
  i++;
  while (i < end - 1) {
    const ws = /^(\s|,)+/.exec(t.slice(i, end));
    if (ws) i += ws[0].length;
    if (t.startsWith("//", i)) {
      const n = t.indexOf("\n", i);
      i = n < 0 ? end : n;
      continue;
    }
    if (t.startsWith("/*", i)) {
      i = t.indexOf("*/", i) + 2;
      continue;
    }
    if (i >= end - 1) break;
    const km = /^(?:([A-Za-z_$][\w$]*)|"([^"]+)"|'([^']+)')\s*:/.exec(t.slice(i, i + 200));
    if (!km) {
      i = valueEnd(t, i) + 1;
      continue;
    }
    const key = km[1] ?? km[2] ?? km[3];
    i += km[0].length;
    const vEnd = valueEnd(t, i);
    entries.push([key, t.slice(i, vEnd).trim()]);
    i = vEnd + 1;
  }
  return entries;
}
const stripStrings = (s) => s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "");
/** The text a copy value shows, with ${expr} turned into {name}; `code` when it is more than text. */
function copyText(src) {
  let s = src.trim();
  const arrow = /^\(?[^()=]*\)?\s*(?::\s*[\w<>[\]| ]+)?\s*=>\s*/.exec(
    s.startsWith("(") || /^[\w$]+\s*=>/.test(s) ? s : "",
  );
  if (arrow) s = s.slice(arrow[0].length).trim();
  if (arrow && s.startsWith("(") && s.endsWith(")")) s = s.slice(1, -1).trim();
  if (/^`(?:[^`\\]|\\.)*`$/s.test(s) && !/\$\{[^}]*`/.test(s)) {
    const body = s
      .slice(1, -1)
      .replace(/\$\{\s*(?:[\w$]+\.)*([\w$]+)[^}]*\}/g, "{$1}")
      .replace(/\\(.)/g, "$1");
    return { text: body, code: false };
  }
  if (/^"(?:[^"\\]|\\.)*"$/.test(s)) return { text: JSON.parse(s), code: false };
  if (/^'(?:[^'\\]|\\.)*'$/.test(s))
    return { text: s.slice(1, -1).replace(/\\'/g, "'").replace(/\\(.)/g, "$1"), code: false };
  if (/^[\s+]*$/.test(stripStrings(s)) && /["'`]/.test(s) && !s.includes("${")) {
    try {
      return { text: Function(`"use strict";return (${s})`)(), code: false };
    } catch {
      /* fall through */
    }
  }
  return { text: s.replace(/\s+/g, " "), code: true };
}

function extractEmails() {
  const dir = join(ROOT, "packages", "academorix", "emails", "src");
  const files = [...walk(join(dir, "emails"), [".tsx"]), join(dir, "i18n.ts")].filter(
    (f) => !/\.test\./.test(f),
  );
  const rows = new Map(); // id -> { file, en, ar, ru, code }
  for (const f of files.sort()) {
    const text = readFileSync(f, "utf8");
    const re = /(?:const\s+(\w+)\s*=\s*)?bilingual\s*\(\s*\{/g;
    let m;
    let n = 0;
    while ((m = re.exec(text))) {
      const start = text.indexOf("{", m.index + m[0].length - 1);
      const outer = parseObject(text, start);
      const byLang = Object.fromEntries(outer.map(([k, v]) => [k, v]));
      if (!byLang.en || !byLang.ar || !byLang.ru) continue;
      const parsed = {};
      for (const l of ["en", "ar", "ru"]) {
        const s = byLang[l].trim();
        parsed[l] = s.startsWith("{") ? parseObject(s, 0) : [];
      }
      const name = m[1] ?? `copy${n}`;
      n++;
      const base = relative(join(dir, "emails"), f).replace(/\.tsx?$/, "");
      const keys = new Set(parsed.en.map(([k]) => k));
      for (const k of keys) {
        const get = (l) => parsed[l].find(([kk]) => kk === k)?.[1];
        const en = get("en");
        const ar = get("ar");
        const ru = get("ru");
        if (en == null) continue;
        const e = copyText(en);
        const id = `email:${base}.${name === "copy" ? "" : name + "."}${k}`.replace(/\.\./g, ".");
        rows.set(id, {
          file: relative(ROOT, f),
          en: e.text,
          ar: ar == null ? null : copyText(ar).text,
          ru: ru == null ? null : copyText(ru).text,
          code: e.code,
          base,
          key: k,
        });
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------- deck extractor

const DECK_TEXT = new Set([
  "title",
  "subtitle",
  "meta",
  "notes",
  "strip",
  "section",
  "lead",
  "body",
  "value",
  "label",
  "what",
  "detail",
  "status",
  "points",
  "statement",
  "columns",
  "rows",
  "payNow",
  "name",
  "fontLabel",
]);
function flattenDeck(obj, slideId, path = "", out = []) {
  if (typeof obj === "string") {
    const last = path
      .split(".")
      .filter((p) => !/^\d+$/.test(p))
      .pop();
    if (DECK_TEXT.has(last)) out.push([`${slideId}.${path}`, obj]);
  } else if (Array.isArray(obj))
    obj.forEach((v, i) => flattenDeck(v, slideId, path ? `${path}.${i}` : `${i}`, out));
  else if (obj && typeof obj === "object")
    for (const [k, v] of Object.entries(obj))
      flattenDeck(v, slideId, path ? `${path}.${k}` : k, out);
  return out;
}
function extractDeck() {
  const dir = join(ROOT, "apps", "pitch", "deck", "content");
  const read = (l) => readJson(join(dir, `academorix-sales.${l}.json`));
  const d = { en: read("en"), ar: read("ar"), ru: read("ru") };
  const rows = new Map();
  const top = (l) => [["title", d[l].title]];
  for (const [k, v] of top("en"))
    rows.set(`deck:${k}`, { en: v, ar: d.ar[k], ru: d.ru[k], slide: 1 });
  d.en.slides.forEach((s, i) => {
    const sid = s.id ?? String(i);
    const pick = (l) => Object.fromEntries(flattenDeck(d[l].slides[i] ?? {}, sid));
    const en = pick("en");
    const ar = pick("ar");
    const ru = pick("ru");
    for (const [k, v] of Object.entries(en))
      rows.set(`deck:${k}`, { en: v, ar: ar[k], ru: ru[k], slide: i + 1 });
  });
  return rows;
}

// ---------------------------------------------------------------- landing

const LANDING_FILE = {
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
export const landId = (english) =>
  "land:" + createHash("sha1").update(english).digest("hex").slice(0, 10);

// ---------------------------------------------------------------- screens and screenshots

/** The app screen a file renders: `mobile /consent`, `console /settings`; null for a shared component. */
function screenOf(file) {
  let m = /^apps\/mobile\/app\/(.+)\.tsx$/.exec(file);
  if (m) {
    const route = m[1]
      .split("/")
      .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index" && seg !== "_layout")
      .join("/");
    return `mobile /${route}`;
  }
  m = /^apps\/console\/src\/routes\/(.+)\.tsx$/.exec(file);
  if (m) {
    const route = m[1]
      .split("/")
      .filter(
        (seg) => !/^\(.*\)$/.test(seg) && seg !== "index" && seg !== "__root" && seg !== "route",
      )
      .join("/")
      .replace(/\$([A-Za-z]\w*)/g, ":$1");
    return `console /${route}`;
  }
  return null;
}

/**
 * Screenshots captured for the review, optional: shots.json is
 * { "shots": [ { "match": "<key, key prefix, or text in Where>", "lang": "ar" (optional), "url": "..." } ] }.
 * The longest match wins. Nothing is invented: a row with no capture and no live page stays blank.
 */
const SHOTS = existsSync(join(HERE, "shots.json"))
  ? (readJson(join(HERE, "shots.json")).shots ?? [])
  : [];
const DECK_HOST = "https://pitch.academorix.com";
const EMAIL_PREVIEW = "http://localhost:3300/preview";

function shotFor(lang, r) {
  if (r.explicitShot) return r.explicitShot;
  let best = null;
  for (const s of SHOTS) {
    if (s.lang && s.lang !== lang) continue;
    const hit =
      r.key === s.match || r.key.startsWith(`${s.match}.`) || (r.where ?? "").includes(s.match);
    if (hit && (!best || s.match.length > best.match.length)) best = s;
  }
  if (best) return best.url;
  // The live deck opens a slide at #<n>; the Arabic and Russian decks sit under /ar/ and /ru/.
  if (r.slide) return `${DECK_HOST}/${lang}/#${r.slide}`;
  // `pnpm --filter @academorix/emails preview` serves every template at /preview/<template>.
  if (r.email) return `${EMAIL_PREVIEW}/${r.email}`;
  return "";
}

// ---------------------------------------------------------------- sheet building

const HEADER = [
  "Key",
  "Tier",
  "Risk",
  "English",
  "Current translation",
  "Where it appears",
  "Screenshot link",
  "Character limit",
  "Glossary hint",
  "Machine flags",
  "Verdict (OK / Fix)",
  "Suggested text",
  "Reviewer note",
];
const sortRows = (a, b) =>
  a.tier - b.tier ||
  a.risk.localeCompare(b.risk) ||
  a.where.localeCompare(b.where) ||
  (a.key < b.key ? -1 : 1);

const emailCache = surfaces.has("email") ? extractEmails() : new Map();
const deckCache = surfaces.has("deck") ? extractDeck() : new Map();

function buildRows(lang) {
  const { en, tr } = loadCatalogs(lang);
  const rows = [];
  const usage = usageOfTerms(en, tr);
  const reg = lang === "ru" ? ruRegister(tr).majority : null;
  const stats = { dropped: 0 };

  if (surfaces.has("product")) {
    const keys = Object.keys(tr).filter((k) => k in en);
    stats.dropped = Object.keys(tr).length - keys.length;
    const used = keyUsage(keys);
    for (const k of keys) {
      const c = classify(k, en[k]);
      const files = used.get(k) ?? [];
      const screen = files.map(screenOf).find(Boolean);
      const where =
        (screen ? `${screen} · ` : "") + (files.join(" ; ") || k.split(".").slice(0, 3).join("."));
      rows.push({
        key: k,
        ...c,
        english: en[k],
        current: tr[k],
        where,
        hint: hintFor(lang, en[k], usage),
        flags: flagsFor({
          lang,
          key: k,
          en: en[k],
          tr: tr[k],
          allowIdentical,
          terms,
          ruMajority: reg,
          limit: charLimit({ key: k, en: en[k] }),
        }),
      });
    }
    stats.missing = Object.keys(en).length - keys.length;
  }
  if (surfaces.has("email") && (lang === "ar" || lang === "ru")) {
    for (const [id, e] of emailCache) {
      if (e[lang] == null) continue;
      const c = classify(null, `${e.base} ${e.key} ${e.en}`.replace(/-/g, " "));
      const cc =
        /^(payment|incident|pickup|document|registration|membership|trial|data-export|password|one-time|new-sign|factor|reset|verify|magic|account-exists|sign-in)/.test(
          e.base,
        )
          ? c
          : c;
      rows.push({
        key: id,
        ...cc,
        english: e.en,
        current: e[lang],
        where: `email · ${e.base} · ${e.file}${e.code ? " (built in code: read the file)" : ""}`,
        email: e.base,
        hint: hintFor(lang, e.en, usage),
        flags: flagsFor({
          lang,
          key: id,
          en: e.en,
          tr: e[lang],
          allowIdentical,
          terms,
          ruMajority: reg,
          limit: charLimit({ key: id, en: e.en }),
        }),
      });
    }
  }
  if (surfaces.has("deck") && (lang === "ar" || lang === "ru")) {
    for (const [id, e] of deckCache) {
      if (e[lang] == null) continue;
      const c = classify(null, e.en);
      rows.push({
        key: id,
        tier: Math.max(c.tier, 3),
        risk: c.tier <= 2 ? c.risk : "sales-deck",
        english: e.en,
        current: e[lang],
        where: `sales deck · slide ${e.slide} · apps/pitch/deck/content`,
        slide: e.slide,
        hint: hintFor(lang, e.en, usage),
        flags: flagsFor({
          lang,
          key: id,
          en: e.en,
          tr: e[lang],
          allowIdentical,
          terms,
          ruMajority: reg,
          limit: charLimit({ key: id, en: e.en }),
        }),
      });
    }
  }
  if (surfaces.has("landing") && LANDING_FILE[lang]) {
    const p = join(ROOT, "apps", "web", "public", "i18n", `${LANDING_FILE[lang]}.json`);
    if (existsSync(p)) {
      const strings = readJson(p).strings ?? {};
      for (const [english, current] of Object.entries(strings)) {
        if (typeof current !== "string") continue;
        const c = classify(null, english);
        rows.push({
          key: landId(english),
          ...c,
          tier: c.risk === "family" ? 3 : c.tier,
          english,
          current,
          where: "website (apps/web)",
          hint: hintFor(lang, english, usage),
          flags: flagsFor({
            lang,
            key: null,
            en: english,
            tr: current,
            allowIdentical,
            terms,
            ruMajority: reg,
            limit: charLimit({ key: null, en: english }),
          }),
        });
      }
    }
  }
  if (surfaces.has("extra")) {
    const dir = join(HERE, "extra");
    if (existsSync(dir))
      for (const f of readdirSync(dir)
        .filter((x) => x.endsWith(".json"))
        .sort()) {
        const doc = readJson(join(dir, f));
        for (const r of doc.rows ?? []) {
          if (r[lang] == null) continue;
          const c = classify(null, r.en);
          rows.push({
            key: `${doc.source}:${r.key}`,
            ...c,
            tier: Math.max(c.tier, 3),
            english: r.en,
            current: r[lang],
            where: `${doc.source}${r.where ? " · " + r.where : ""}`,
            explicitLimit: r.limit,
            explicitShot: r.shot,
            hint: hintFor(lang, r.en, usage),
            flags: flagsFor({
              lang,
              key: null,
              en: r.en,
              tr: r[lang],
              allowIdentical,
              terms,
              ruMajority: reg,
              limit: charLimit({ key: null, en: r.en, limit: r.limit }),
              voice: !!(doc.voice || r.voice),
            }),
          });
        }
      }
  }
  for (const r of rows) {
    r.limit = charLimit({ key: r.key, en: r.english, limit: r.explicitLimit });
    r.shot = shotFor(lang, r);
  }
  rows.sort(sortRows);
  return { rows, stats, usage, en, tr };
}

// ---------------------------------------------------------------- glossary files

function glossaryMd(lang, usage) {
  const info = LANGS[lang];
  const L = [];
  L.push(`# Glossary: ${info.name} (${lang})`, "");
  L.push(
    "Draft for the native reviewer. Generated by `make.mjs` from the catalog; do not edit by hand.",
    "",
  );
  L.push("- **Who reviews it:** a native reader of " + info.name + " (role: native reviewer).");
  L.push(
    "- **What we need back:** fill the last column. Write the word you approve for each term, or OK if the current word is right.",
  );
  L.push("- **By when:** TO SET", "");
  if (lang === "ar")
    L.push(
      "Decided rows come from `docs/standards/arabic-glossary.md`. Keep them unless you see a real fault, and say why.",
      "Academorix stays in Latin script, also inside Arabic sentences.",
      "",
    );
  L.push(
    "| English term | Group | Decided | Used today (count) | Also used | Avoid | Note | Approved term (reviewer) |",
  );
  L.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  const cell = (s) =>
    String(s ?? "")
      .replace(/\|/g, "\\|")
      .replace(/\n/g, " ");
  for (const t of terms) {
    const forms = usage.get(t.term) ?? [];
    const top = forms
      .map((f) => (f.ranked[0] ? `${f.form}: ${f.ranked[0][0]} (${f.ranked[0][1]})` : null))
      .filter(Boolean)
      .join("; ");
    const others = forms
      .flatMap((f) => f.ranked.slice(1, 3).map(([s, n]) => `${f.form}: ${s} (${n})`))
      .join("; ");
    L.push(
      `| ${cell(t.term)} | ${t.group} | ${cell(t.fixed?.[lang] ?? "")} | ${cell(top || "not found as a full string")} | ${cell(others)} | ${cell((t.avoid?.[lang] ?? []).join(", "))} | ${cell(t.note ?? "")} |  |`,
    );
  }
  L.push(
    "",
    "Names that are never translated: Academorix, Figentra, Oversight, Footbar, PlayerCard, and the academy's own name and level words (they come from the academy).",
    "",
  );
  return L.join("\n");
}

// ---------------------------------------------------------------- run

const summary = [];
for (const lang of langs) {
  const { rows, stats, usage } = buildRows(lang);
  const dir = join(outDir, lang);
  const counts = {};
  const flagCounts = {};
  for (const r of rows) {
    counts[r.tier] = (counts[r.tier] ?? 0) + 1;
    for (const f of r.flags) flagCounts[f.split(":")[0]] = (flagCounts[f.split(":")[0]] ?? 0) + 1;
  }
  summary.push({ lang, name: LANGS[lang].name, total: rows.length, counts, flagCounts, stats });
  if (checkOnly) continue;
  mkdirSync(dir, { recursive: true });
  if (risksOnly) {
    const t = rows.filter((r) => risksOnly.has(r.risk));
    const data = t.map((r) => [
      r.key,
      r.tier,
      r.risk,
      r.english,
      r.current,
      r.where,
      r.shot,
      r.limit ?? "",
      r.hint,
      r.flags.join(" "),
      "",
      "",
      "",
    ]);
    writeFileSync(join(dir, "priority.csv"), toCsv(HEADER, data));
  }
  for (const tier of risksOnly ? [] : [1, 2, 3, 4]) {
    if (!tiers.includes(tier)) continue;
    const t = rows.filter((r) => r.tier === tier);
    const data = t.map((r) => [
      r.key,
      r.tier,
      r.risk,
      r.english,
      r.current,
      r.where,
      r.shot,
      r.limit ?? "",
      r.hint,
      r.flags.join(" "),
      "",
      "",
      "",
    ]);
    writeFileSync(join(dir, `${TIER_FILES[tier]}.csv`), toCsv(HEADER, data));
  }
  writeFileSync(join(dir, "glossary.md"), glossaryMd(lang, usage));
}

const md = [];
md.push(
  "# Language review sheets: summary",
  "",
  "Generated by `make.mjs`. Rows per tier are for the surfaces named in the command that made them.",
  "",
);
md.push(
  "| Code | Language | Rows | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Product keys not in English (dropped) |",
);
md.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const s of summary)
  md.push(
    `| ${s.lang} | ${s.name} | ${s.total} | ${s.counts[1] ?? 0} | ${s.counts[2] ?? 0} | ${s.counts[3] ?? 0} | ${s.counts[4] ?? 0} | ${s.stats.dropped ?? 0} |`,
  );
md.push("", "## Machine flags (rows carrying each flag, all tiers)", "");
const allFlags = [...new Set(summary.flatMap((s) => Object.keys(s.flagCounts)))].sort();
md.push(
  `| Code | ${allFlags.join(" | ")} |`,
  `| --- | ${allFlags.map(() => "---:").join(" | ")} |`,
);
for (const s of summary)
  md.push(`| ${s.lang} | ${allFlags.map((f) => s.flagCounts[f] ?? 0).join(" | ")} |`);
md.push("");
if (checkOnly) console.log(md.join("\n"));
else {
  mkdirSync(outDir, { recursive: true });
  const file = join(
    outDir,
    langs.length === 1
      ? `SUMMARY-${langs[0]}.md`
      : opt("beta", false)
        ? "SUMMARY-beta.md"
        : "SUMMARY.md",
  );
  writeFileSync(file, md.join("\n"));
  console.log(md.join("\n"));
}
