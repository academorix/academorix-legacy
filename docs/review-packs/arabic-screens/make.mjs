#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * The Arabic review pack for the console, the mobile app and the family-facing pages (ACA-698).
 * One sheet: every Arabic string those surfaces show, beside its English source, with the screen
 * or route, the maximum length and three flags (consent text, new since 19 Nov, machine-made).
 *
 *   node docs/review-packs/arabic-screens/make.mjs            # write sheet-ar.csv and SUMMARY.md
 *   node docs/review-packs/arabic-screens/make.mjs --check    # print the summary, write nothing
 *   node docs/review-packs/arabic-screens/make.mjs --since 2026-11-19 --tracker /work/state/i18n-tracker
 *
 * Sources (all read only):
 *   catalog   packages/figentra/i18n/locales/{en,ar}.json, keys found in apps/console/src, apps/mobile
 *             and packages/** (keys only another app uses are left out: Ops, Oversight, Studio, website)
 *   desktop   apps/console/src/desktop-strings/{en,ar}.json   (the desktop app's menus)
 *   website   the family pages of the website (/join/[token], /documents/sign/[id], /c/[token], /check,
 *             /check/[number]): their own word tables and the apps/web/public/i18n/ar.json strings they name
 *   sites     the `labels` and `v2` areas of services/comms/marketing/seed/site-words.json (the frame
 *             of every academy website)
 *   routes    apps/console/src/app/router.tsx, apps/mobile/app/** (expo-router), the import graph
 *   since     the Arabic at the newest ancestor of HEAD committed before --since (git), for "new" and "changed"
 *   tracker   <dir>/ar.jsonl of the translation tracker (ACA-2354) when it exists: a row a person
 *             moved to reviewed or approved is not machine-made
 *   shots     shots.json (optional): RTL captures per screen, desktop and 375 px (see README.md)
 *
 * Same input gives the same output: no dates, no random order. Reuses the language-review helpers
 * (docs/reviews/language-review/lib.mjs, risk.mjs) so the flags and limits match the ACA-120 pack.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ROOT, loadCatalogs, readJson, toCsv, walk } from "../../reviews/language-review/lib.mjs";
import { charLimit, flagsFor } from "../../reviews/language-review/risk.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The website-string id of the ACA-120 pack (language-review make.mjs `landId`), so apply.mjs finds it. */
const landId = (english) => "land:" + createHash("sha1").update(english).digest("hex").slice(0, 10);
const LR = join(ROOT, "docs", "reviews", "language-review");

// ---------------------------------------------------------------- args

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? dflt : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true;
};
const SINCE = String(opt("since", "2026-11-19"));
const TRACKER = String(opt("tracker", "/work/state/i18n-tracker"));
const checkOnly = !!opt("check", false);
const outDir = String(opt("out", HERE));

// ---------------------------------------------------------------- shared checks (as in the ACA-120 pack)

const terms = readJson(join(LR, "terms.json")).terms.map((t) => ({
  ...t,
  wordRe: new RegExp(
    `\\b(${t.forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
    "i",
  ),
}));
const config = readJson(join(ROOT, "packages", "figentra", "i18n", "check.config.json"));
const allowIdentical = new Set(config.allowIdentical ?? []);

/** Consent wording: the consent rules of risk.mjs, read on their own (a medical consent is still consent). */
const CONSENT_TEXT =
  /\b(consent\w*|waiver|opt.?in|opt.?out|permission slip|e.?sign\w*|signature|signed (by|and|off)|i agree|you agree|by (continuing|signing|tapping)|terms of|terms and|photo release|withdraw\w*)\b/i;
const CONSENT_KEY = /(^|\.)(consents?|waivers?|signatures?|esign\w*|optin|optout)(\.|$)|[cC]onsent/;
const isConsent = (key, en) => CONSENT_KEY.test(key ?? "") || CONSENT_TEXT.test(en ?? "");

// ---------------------------------------------------------------- git: the Arabic as it was on --since

const git = (...args) =>
  execFileSync("git", ["-C", ROOT, ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
let baseRev = "";
try {
  // The newest ancestor of HEAD committed before --since: the trains of the 18th, not the 13 Nov
  // first-parent line (development took no merges between the two).
  baseRev = git("rev-list", "-1", `--before=${SINCE}T00:00:00Z`, "HEAD").trim();
} catch {
  baseRev = "";
}
/** A file's text at the baseline commit, or null (no git, or the file did not exist then). */
const atBase = (rel) => {
  if (!baseRev) return null;
  try {
    return git("show", `${baseRev}:${rel}`);
  } catch {
    return null;
  }
};
const sinceOf = (base, key, current) => {
  if (!baseRev) return "";
  if (!base || !(key in base)) return "new";
  return base[key] === current ? "" : "changed";
};

// ---------------------------------------------------------------- tracker: who made each string

const trackerRows = new Map();
const trackerFile = join(TRACKER, "ar.jsonl");
if (existsSync(trackerFile))
  for (const line of readFileSync(trackerFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r.key) trackerRows.set(r.key, r);
    } catch {
      // a torn last line after a crash: the tracker itself recovers it
    }
  }
/** Every Arabic string here was written by an agent; only a person's recorded read takes the flag off. */
const machineMade = (key) => {
  const r = key ? trackerRows.get(key) : null;
  if (r && (r.status === "reviewed" || r.status === "approved")) return "";
  return r?.translator ? `yes (${r.translator})` : "yes";
};

// ---------------------------------------------------------------- source files

const APP = {
  console: join(ROOT, "apps", "console", "src"),
  mobile: join(ROOT, "apps", "mobile"),
  web: join(ROOT, "apps", "web"),
};
const ALIAS = { console: APP.console, mobile: APP.mobile, web: APP.web };
const rel = (p) => relative(ROOT, p);
const appOf = (abs) => {
  for (const [name, dir] of Object.entries(APP)) if (abs.startsWith(dir + "/")) return name;
  return null;
};

const files = [join(ROOT, "apps"), join(ROOT, "packages")]
  .flatMap((r) => walk(r, [".ts", ".tsx"]))
  .filter((f) => !/\.(test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts"))
  .sort();
const texts = new Map();
const readText = (f) => {
  if (texts.has(f)) return texts.get(f);
  let t = "";
  try {
    t = readFileSync(f, "utf8");
  } catch {
    t = "";
  }
  if (appOf(f)) texts.set(f, t);
  return t;
};

// ---------------------------------------------------------------- import graph (one app at a time)

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
function resolveSpec(fromFile, spec) {
  const app = appOf(fromFile);
  let base;
  if (spec.startsWith("@/")) base = join(ALIAS[app], spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
  else return null;
  const noJs = base.replace(/\.(m?js)$/, "");
  for (const c of [
    base,
    `${noJs}.tsx`,
    `${noJs}.ts`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ])
    if (existsSync(c) && /\.tsx?$/.test(c)) return c;
  return null;
}
const importsOf = new Map();
function importsFor(f) {
  if (importsOf.has(f)) return importsOf.get(f);
  const out = [];
  const t = readText(f);
  IMPORT_RE.lastIndex = 0;
  let m;
  while ((m = IMPORT_RE.exec(t))) {
    const r = resolveSpec(f, m[1]);
    if (r && appOf(r) === appOf(f)) out.push(r);
  }
  importsOf.set(f, out);
  return out;
}

/** For every file a route reaches: how many routes reach it and the first few (sorted). */
const reach = new Map(); // file -> Set(route)
function spread(routeFile, route) {
  const seen = new Set([routeFile]);
  const queue = [routeFile];
  while (queue.length) {
    const f = queue.shift();
    if (!reach.has(f)) reach.set(f, new Set());
    reach.get(f).add(route);
    for (const n of importsFor(f))
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
  }
}

// ---------------------------------------------------------------- routes: mobile (expo-router)

/** Mobile routes a family (guardian or athlete) uses. Everything else on mobile is staff-facing. */
const FAMILY_MOBILE = [
  "family",
  "athlete",
  "consent",
  "documents",
  "payment-methods",
  "pay",
  "pay-split",
  "invoices",
  "refund",
  "return",
  "wallet",
  "wallet-pass",
  "orders",
  "shop",
  "enrollment",
  "join",
  "forms",
  "contact-preferences",
  "rsvp-reason",
  "player-card",
  "goals",
  "checklist",
  "extras",
  "medical/:athleteId",
  "safety/consents",
  "safety/pickup",
  "safety/pickup-person",
  "safety/access",
  "safety/code",
  "safety/medical",
  "safety/medical-edit",
  "safety/concern",
];
const isFamilyMobile = (route) =>
  FAMILY_MOBILE.some((p) => route === `/${p}` || route.startsWith(`/${p}/`));

const routeFiles = new Map(); // file -> Set(screen label)
const addRoute = (file, label) => {
  if (!routeFiles.has(file)) routeFiles.set(file, new Set());
  routeFiles.get(file).add(label);
};
const family = new Set(); // screen labels that are family-facing

for (const f of files) {
  const m = /^apps\/mobile\/app\/(.+)\.tsx$/.exec(rel(f));
  if (!m || m[1].split("/").some((s) => s.startsWith("+"))) continue;
  const route =
    "/" +
    m[1]
      .split("/")
      .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index" && seg !== "_layout")
      .map((seg) => seg.replace(/^\[(\.\.\.)?(\w+)\]$/, ":$2"))
      .join("/");
  const label = `mobile ${route === "/" ? "/" : route.replace(/\/$/, "")}`;
  addRoute(f, label);
  if (isFamilyMobile(route)) family.add(label);
}

// ---------------------------------------------------------------- routes: console (router.tsx)

/** Source without `//` and `/* *\/` comments; strings are kept whole (a path such as "entities/*" stays). */
function stripComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && src[i + 1] === "/") {
      const n = src.indexOf("\n", i);
      i = n < 0 ? src.length : n;
    } else if (c === "/" && src[i + 1] === "*") {
      const n = src.indexOf("*/", i + 2);
      i = n < 0 ? src.length : n + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const ROUTER = join(APP.console, "app", "router.tsx");
const routerKeys = new Map(); // catalog key -> Set(screen label) for page titles in the route tree
const dbgRouter = { tags: 0, hit: 0, miss: new Set(), paths: 0, maxDepth: 0 };
{
  const t = readText(ROUTER);
  const loaders = new Map();
  for (const m of t.matchAll(/const\s+(\w+)\s*=\s*\(\)\s*=>\s*import\(\s*"([^"]+)"\s*\)/g))
    loaders.set(m[1], m[2]);
  const nameFile = new Map();
  dbgRouter.nameFile = nameFile;
  for (const m of t.matchAll(
    /const\s+(\w+)\s*=\s*named\(\s*(?:\(\)\s*=>\s*import\(\s*"([^"]+)"\s*\)|(\w+))\s*,/g,
  )) {
    const spec = m[2] ?? loaders.get(m[3]);
    const file = spec && resolveSpec(ROUTER, spec);
    if (file) nameFile.set(m[1], file);
  }
  for (const m of t.matchAll(
    /const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*"([^"]+)"\s*\)/g,
  )) {
    const file = resolveSpec(ROUTER, m[2]);
    if (file) nameFile.set(m[1], file);
  }
  for (const m of t.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)) {
    const file = resolveSpec(ROUTER, m[2]);
    if (!file) continue;
    for (const part of m[1].split(",")) {
      const name = part
        .replace(/^\s*type\s+/, "")
        .split(/\s+as\s+/)
        .pop()
        .trim();
      if (/^[A-Z]\w*$/.test(name) && !nameFile.has(name)) nameFile.set(name, file);
    }
  }
  // Walk the route tree: every `{` opens an object, `path: "x"` names it, `<Name` renders a page there.
  const start = t.indexOf("export const routes");
  const body = stripComments(t.slice(start));
  const stack = [];
  const full = () => {
    const segs = stack.map((o) => o.path).filter((p) => p != null && p !== "");
    const p = "/" + segs.join("/");
    return `console ${p.replace(/\/+/g, "/").replace(/\?/g, "")}`;
  };
  const TOKEN =
    /\{|\}|path:\s*"([^"]*)"|<([A-Z]\w*)|"([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)"/g;
  let m;
  while ((m = TOKEN.exec(body))) {
    if (m[0] === "{") stack.push({ path: null });
    else if (m[0] === "}") stack.pop();
    else if (m[1] != null) {
      dbgRouter.paths++;
      dbgRouter.maxDepth = Math.max(dbgRouter.maxDepth, stack.length);
      if (stack.length) stack[stack.length - 1].path = m[1];
    } else if (m[2]) {
      const file = nameFile.get(m[2]);
      dbgRouter.tags++;
      if (file) dbgRouter.hit++;
      else dbgRouter.miss.add(m[2]);
      if (file) addRoute(file, full());
    } else if (m[3]) {
      if (!routerKeys.has(m[3])) routerKeys.set(m[3], new Set());
      routerKeys.get(m[3]).add(full());
    }
  }
}

// ---------------------------------------------------------------- routes: the website's family pages

const WEB_FAMILY = [
  ["join/[token]/page.tsx", "/join/:token"],
  ["c/[token]/page.tsx", "/c/:token"],
  ["documents/sign/[id]/page.tsx", "/documents/sign/:id"],
  ["check/page.tsx", "/check"],
  ["check/[number]/page.tsx", "/check/:number"],
];
for (const [file, route] of WEB_FAMILY) {
  const abs = join(APP.web, "app", "[locale]", file);
  if (!existsSync(abs)) continue;
  const label = `website ${route}`;
  addRoute(abs, label);
  family.add(label);
}

for (const [file, labels] of [...routeFiles.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
  for (const label of [...labels].sort()) spread(file, label);

// ---------------------------------------------------------------- catalog key usage

const { en, tr: ar } = loadCatalogs("ar");
const KEY_RE = /["'`]([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)["'`]/g;
const keyFiles = new Map(); // key -> sorted file list
for (const f of files) {
  const t = readText(f);
  KEY_RE.lastIndex = 0;
  let m;
  while ((m = KEY_RE.exec(t))) {
    const k = m[1];
    if (!(k in ar)) continue;
    if (!keyFiles.has(k)) keyFiles.set(k, new Set());
    keyFiles.get(k).add(rel(f));
  }
}

// Keys built at run time (`console.x.${id}`, "console.x." + id): the files that build them, by prefix.
const PREFIX_RE =
  /`([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)\.\$\{|["']([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)\.["']\s*\+/g;
const prefixFiles = new Map();
for (const f of files) {
  const t = readText(f);
  PREFIX_RE.lastIndex = 0;
  let m;
  while ((m = PREFIX_RE.exec(t))) {
    const p = m[1] ?? m[2];
    if (!prefixFiles.has(p)) prefixFiles.set(p, new Set());
    prefixFiles.get(p).add(rel(f));
  }
}
function builtBy(key) {
  const segs = key.split(".");
  for (let n = segs.length - 1; n >= 2; n--) {
    const hit = prefixFiles.get(segs.slice(0, n).join("."));
    if (hit) return [...hit];
  }
  return [];
}
for (const k of Object.keys(ar))
  if (!keyFiles.has(k)) {
    const by = builtBy(k);
    if (by.length) keyFiles.set(k, new Set(by));
  }

const inScope = (file) =>
  file.startsWith("apps/console/") ||
  file.startsWith("apps/mobile/") ||
  file.startsWith("packages/");
/** Namespaces only another app shows (Ops console, marketing site). Left out when no file names the key. */
const OTHER_ONLY = new Set(["ops", "marketing"]);

const surfaceOrder = ["family", "mobile", "console", "shared"];
function placeOf(key, fileList) {
  const screens = new Set(routerKeys.get(key) ?? []);
  const surfaces = new Set();
  for (const f of fileList) {
    for (const s of reach.get(join(ROOT, f)) ?? []) screens.add(s);
    if (f.startsWith("apps/console/")) surfaces.add("console");
    else if (!f.startsWith("apps/mobile/")) surfaces.add("shared");
  }
  for (const s of screens) {
    if (s.startsWith("console ")) surfaces.add("console");
    else if (family.has(s)) surfaces.add("family");
    else if (s.startsWith("mobile ")) surfaces.add("mobile");
  }
  if (fileList.some((f) => f.startsWith("apps/mobile/")) && !surfaces.has("family"))
    surfaces.add("mobile");
  if (surfaces.size > 1) surfaces.delete("shared");
  return { screens: [...screens].sort(), surfaces };
}
const screenCell = (screens, fileList) => {
  if (screens.length === 0)
    return fileList.length
      ? "shared component (no single screen)"
      : "not found in code (key built at run time)";
  const shown = screens.slice(0, 3).join(" · ");
  return screens.length > 3 ? `${shown} · +${screens.length - 3} more` : shown;
};

// ---------------------------------------------------------------- rows

const rows = [];
const push = (r) => {
  const limit = charLimit({ key: r.limitKey ?? r.key, en: r.english });
  rows.push({
    ...r,
    limit,
    consent: isConsent(r.catalogKey, r.english) ? "yes" : "",
    flags: flagsFor({
      lang: "ar",
      key: r.catalogKey ?? null,
      en: r.english,
      tr: r.arabic,
      allowIdentical,
      terms,
      ruMajority: null,
      limit,
    }),
  });
};

// 1. The product catalog.
const baseCatalog = (() => {
  const t = atBase("packages/figentra/i18n/locales/ar.json");
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
})();
let leftOut = 0;
for (const k of Object.keys(ar).sort()) {
  if (!(k in en)) continue;
  const all = [...(keyFiles.get(k) ?? [])].sort();
  const used = all.filter(inScope);
  if (all.length && !used.length && !routerKeys.has(k)) {
    leftOut++;
    continue;
  }
  if (!all.length && !routerKeys.has(k) && OTHER_ONLY.has(k.split(".")[0])) {
    leftOut++;
    continue;
  }
  const { screens, surfaces } = placeOf(k, used);
  if (!surfaces.size) {
    const ns = k.split(".")[0];
    surfaces.add(ns === "console" ? "console" : ns === "mobile" ? "mobile" : "shared");
  }
  push({
    key: k,
    catalogKey: k,
    surface: surfaceOrder.filter((s) => surfaces.has(s)).join(" + "),
    screens,
    screen: screenCell(screens, used),
    file: used[0] ?? "",
    english: en[k],
    arabic: ar[k],
    since: sinceOf(baseCatalog, k, ar[k]),
    machine: machineMade(k),
  });
}

// 2. The desktop app's own menus.
{
  const dir = join(APP.console, "desktop-strings");
  if (existsSync(join(dir, "ar.json")) && existsSync(join(dir, "en.json"))) {
    const den = readJson(join(dir, "en.json"));
    const dar = readJson(join(dir, "ar.json"));
    const t = atBase("apps/console/src/desktop-strings/ar.json");
    let base = null;
    try {
      base = t ? JSON.parse(t) : null;
    } catch {
      base = null;
    }
    for (const k of Object.keys(dar).sort()) {
      if (typeof den[k] !== "string" || typeof dar[k] !== "string") continue;
      push({
        key: `desktop:${k}`,
        limitKey: k,
        surface: "console",
        screens: ["console desktop app (menus)"],
        screen: "console desktop app (menus)",
        file: "apps/console/src/desktop-strings/ar.json",
        english: den[k],
        arabic: dar[k],
        since: sinceOf(base, k, dar[k]),
        machine: "yes",
      });
    }
  }
}

// 3. Words kept in a file's own `en: { … }` / `ar: { … }` tables: the family pages of the website
//    (apps/web). The frame of every academy website reads the site word catalogue instead (3b).
/**
 * Every `ar` table in a TS file, paired with the `en` table before it at the same indent, flattened
 * to `field` / `nested.field` -> text. One-line string values only; a function or a template built
 * at run time is left out (the page builds it from the parts that are here).
 */
function localeTables(text) {
  if (!text) return [];
  const lines = text.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)(en|ar):\s*\{\s*$/.exec(lines[i]);
    if (!open) continue;
    const indent = open[1];
    const out = {};
    const prefix = [];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (new RegExp(`^${indent}\\},?\\s*$`).test(line)) break;
      const s = line.trim();
      if (!s || s.startsWith("//")) continue;
      if (/^},?$/.test(s)) {
        prefix.pop();
        continue;
      }
      const nest = /^(\w+):\s*\{\s*$/.exec(s);
      if (nest) {
        prefix.push(nest[1]);
        continue;
      }
      const inline = /^(\w+):\s*\{(.*)\},?$/.exec(s);
      if (inline) {
        for (const p of inline[2].matchAll(/(\w+):\s*"((?:[^"\\]|\\.)*)"/g))
          out[[...prefix, inline[1], p[1]].join(".")] = JSON.parse(`"${p[2]}"`);
        continue;
      }
      const leaf = /^(\w+):\s*"((?:[^"\\]|\\.)*)",?$/.exec(s);
      if (leaf) out[[...prefix, leaf[1]].join(".")] = JSON.parse(`"${leaf[2]}"`);
    }
    blocks.push({ lang: open[2], indent, out });
  }
  const pairs = [];
  const used = new Set();
  blocks.forEach((b, i) => {
    if (b.lang !== "ar") return;
    for (let j = i - 1; j >= 0; j--)
      if (blocks[j].lang === "en" && blocks[j].indent === b.indent && !used.has(j)) {
        used.add(j);
        pairs.push({ en: blocks[j].out, ar: b.out });
        return;
      }
  });
  return pairs;
}
/** One row per Arabic entry of each table pair in `file`. */
function pushTables(file, prefix, screens) {
  const text = readFileSync(join(ROOT, file), "utf8");
  const now = localeTables(text);
  const before = localeTables(atBase(file));
  now.forEach((pair, n) => {
    const base = before[n]?.ar ?? {};
    for (const k of Object.keys(pair.ar).sort()) {
      if (pair.en[k] == null) continue;
      push({
        key: `${prefix}${now.length > 1 ? `#${n + 1}` : ""}.${k}`,
        surface: "family",
        screens,
        screen: screenCell(screens, [file]),
        file,
        english: pair.en[k],
        arabic: pair.ar[k],
        since: baseRev ? (k in base ? (base[k] === pair.ar[k] ? "" : "changed") : "new") : "",
        machine: "yes",
      });
    }
  });
}
// 3b. The frame of every academy website: the `labels` and `v2` areas of the site word catalogue
//     (services/comms/marketing/seed/site-words.json, which the sites app and the Ops words editor
//     read). They are the two tables apps/sites/lib/labels.ts and v2-labels.ts held before both were
//     retired (sites revamp, ACA-1122), so the rows keep their `sites:frame.*` / `sites:v2.*` ids.
{
  const file = "services/comms/marketing/seed/site-words.json";
  const screens = ["academy website (every page)"];
  const AREA_ROWS = { labels: "frame", v2: "v2" };
  const entries = (text) => {
    try {
      const list = JSON.parse(text ?? "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const arabicOf = (list) =>
    Object.fromEntries(list.filter((e) => typeof e?.ar === "string").map((e) => [e.key, e.ar]));
  // At a baseline before the catalogue existed, the Arabic was in the two retired files' tables.
  const seedThen = atBase(file);
  const before = seedThen
    ? arabicOf(entries(seedThen))
    : Object.fromEntries(
        [
          ["labels", "apps/sites/lib/labels.ts"],
          ["v2", "apps/sites/lib/v2-labels.ts"],
        ].flatMap(([area, old]) =>
          localeTables(atBase(old)).flatMap((pair) =>
            Object.entries(pair.ar).map(([k, text]) => [`${area}.${k}`, text]),
          ),
        ),
      );
  const now = entries(readFileSync(join(ROOT, file), "utf8"))
    .filter((e) => typeof e?.key === "string")
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const e of now) {
    const dot = e.key.indexOf(".");
    const name = AREA_ROWS[e.key.slice(0, dot)];
    if (!name || typeof e.en !== "string" || typeof e.ar !== "string" || !e.ar.trim()) continue;
    push({
      key: `sites:${name}.${e.key.slice(dot + 1)}`,
      surface: "family",
      screens,
      screen: screenCell(screens, [file]),
      file,
      english: e.en,
      arabic: e.ar,
      since: sinceOf(before, e.key, e.ar),
      machine: "yes",
    });
  }
}

// 4. The website's family pages. The website's own frame (header, footer, menus and the marketing
//    content they pull in) is in the ACA-120 pack as landing rows; only what these pages add is here:
//    their own word tables, and website-dictionary strings their files name.
{
  const chrome = new Set();
  for (const root of [
    "app/[locale]/layout.tsx",
    "app/providers.tsx",
    "app/[locale]/not-found.tsx",
  ]) {
    const abs = join(APP.web, root);
    if (!existsSync(abs)) continue;
    const queue = [abs];
    chrome.add(abs);
    while (queue.length)
      for (const n of importsFor(queue.shift()))
        if (!chrome.has(n)) {
          chrome.add(n);
          queue.push(n);
        }
  }
  const pages = [...reach.entries()]
    .filter(([file]) => appOf(file) === "web" && !chrome.has(file))
    .map(([file, screens]) => [file, [...screens].filter((s) => family.has(s)).sort()])
    .filter(([, screens]) => screens.length)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [file, screens] of pages)
    pushTables(
      rel(file),
      `web:${rel(file)
        .split("/")
        .pop()
        .replace(/\.tsx?$/, "")}`,
      screens,
    );

  const dictFile = join(APP.web, "public", "i18n", "ar.json");
  if (existsSync(dictFile)) {
    const strings = readJson(dictFile).strings ?? {};
    const t = atBase("apps/web/public/i18n/ar.json");
    let base = {};
    try {
      base = t ? (JSON.parse(t).strings ?? {}) : {};
    } catch {
      base = {};
    }
    const norm = (s) => s.replace(/\s+/g, " ").trim();
    const literalsByScreen = new Map(); // normalised text -> Set(screen)
    for (const [file, screens] of pages) {
      const src = readText(file);
      const found = new Set();
      for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)+)"|'((?:[^'\\\n]|\\.)+)'|`([^`$]+)`/g))
        found.add(norm((m[1] ?? m[2] ?? m[3]).replace(/\\(["'\\])/g, "$1")));
      for (const m of src.matchAll(/>([^<>{}]+)</g)) found.add(norm(m[1].replace(/&apos;/g, "'")));
      for (const s of found) {
        if (!s) continue;
        if (!literalsByScreen.has(s)) literalsByScreen.set(s, new Set());
        for (const w of screens) literalsByScreen.get(s).add(w);
      }
    }
    for (const english of Object.keys(strings).sort()) {
      const current = strings[english];
      if (typeof current !== "string") continue;
      const screens = literalsByScreen.get(norm(english));
      if (!screens) continue;
      const list = [...screens].sort();
      push({
        key: landId(english),
        surface: "family",
        screens: list,
        screen: screenCell(list, ["apps/web"]),
        file: "apps/web/public/i18n/ar.json",
        english,
        arabic: current,
        since: baseRev
          ? english in base
            ? base[english] === current
              ? ""
              : "changed"
            : "new"
          : "",
        machine: "yes",
      });
    }
  }
}

// ---------------------------------------------------------------- screenshots

const SHOTS = existsSync(join(HERE, "shots.json"))
  ? (readJson(join(HERE, "shots.json")).shots ?? [])
  : [];
const shotByScreen = new Map(SHOTS.map((s) => [s.screen, s]));
const KEY_SCREENS = existsSync(join(HERE, "screens.json"))
  ? (readJson(join(HERE, "screens.json")).screens ?? [])
  : [];
const known = new Set(rows.flatMap((r) => r.screens));
const unknownScreens = KEY_SCREENS.map((k) => k.screen).filter((s) => !known.has(s));
for (const r of rows) {
  const s = r.screens.map((x) => shotByScreen.get(x)).find(Boolean);
  r.desktop = s?.desktop ?? "";
  r.phone = s?.phone ?? "";
}

// ---------------------------------------------------------------- write

const rank = (s) => surfaceOrder.indexOf(s.split(" + ")[0]);
rows.sort(
  (a, b) =>
    rank(a.surface) - rank(b.surface) ||
    a.surface.localeCompare(b.surface) ||
    (a.screens[0] ?? "~").localeCompare(b.screens[0] ?? "~") ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
);

const HEADER = [
  "Key",
  "Surface",
  "Screen or route",
  "File",
  "English",
  "Arabic",
  "Max length",
  "Consent text",
  `New since ${SINCE}`,
  "Machine-made",
  "Other machine flags",
  "RTL screenshot (desktop)",
  "RTL screenshot (375 px)",
  "Mark (OK / Wording / RTL / Cut-off)",
  "Suggested text",
  "Reviewer note",
];
const data = rows.map((r) => [
  r.key,
  r.surface,
  r.screen,
  r.file,
  r.english,
  r.arabic,
  r.limit ?? "",
  r.consent,
  r.since,
  r.machine,
  r.flags.join(" "),
  r.desktop,
  r.phone,
  "",
  "",
  "",
]);

const count = (pred) => rows.filter(pred).length;
const bySurface = new Map();
for (const r of rows) bySurface.set(r.surface, (bySurface.get(r.surface) ?? 0) + 1);
const flagCounts = new Map();
for (const r of rows)
  for (const f of r.flags) {
    const name = f.split(":")[0];
    flagCounts.set(name, (flagCounts.get(name) ?? 0) + 1);
  }
const md = [
  "# Arabic review sheet: summary",
  "",
  "Generated by `make.mjs`; do not edit by hand. Counts are rows of `sheet-ar.csv`.",
  "",
  "| | Rows |",
  "| --- | ---: |",
  `| All | ${rows.length} |`,
  ...[...bySurface.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([s, n]) => `| Surface: ${s} | ${n} |`),
  `| Consent text | ${count((r) => r.consent)} |`,
  `| New since ${SINCE} | ${count((r) => r.since === "new")} |`,
  `| Changed since ${SINCE} | ${count((r) => r.since === "changed")} |`,
  `| Machine-made | ${count((r) => r.machine)} |`,
  `| With a max length | ${count((r) => r.limit != null)} |`,
  `| On no single screen (shared component or key built at run time) | ${count((r) => !r.screens.length)} |`,
  `| With an RTL screenshot | ${count((r) => r.desktop || r.phone)} |`,
  "",
  `Catalog keys left out because only another app shows them (Ops, Oversight, Studio, the marketing site): ${leftOut}.`,
  "",
  `Baseline for "new" and "changed": ${baseRev ? `\`${baseRev.slice(0, 10)}\`, the newest ancestor of HEAD committed before ${SINCE}` : "none (no git history): the column is blank"}.`,
  `Translation tracker: ${trackerRows.size ? `${trackerRows.size} Arabic rows read from \`${trackerFile}\`` : "no Arabic state found, so no string has a recorded human read and every row is machine-made"}.`,
  "",
  "## RTL screenshots of the key screens",
  "",
  "From `screens.json`; a capture listed in `shots.json` links every row of its screen. Desktop is 1440 x 900, phone is 375 px wide.",
  "",
  "| Screen or route | Persona | Rows naming it | Desktop | 375 px |",
  "| --- | --- | ---: | --- | --- |",
  ...KEY_SCREENS.map((k) => {
    const shot = shotByScreen.get(k.screen);
    const cellFor = (size, url) =>
      !k.sizes.includes(size) ? "n/a" : url ? `[open](${url})` : "to capture";
    const n = rows.filter((r) => r.screens.includes(k.screen)).length;
    return `| ${k.screen} | ${k.persona} | ${n} | ${cellFor("desktop", shot?.desktop)} | ${cellFor("phone", shot?.phone)} |`;
  }),
  ...(unknownScreens.length
    ? [
        "",
        `Not a screen of the sheet (check the spelling in screens.json): ${unknownScreens.join(", ")}.`,
      ]
    : []),
  "",
  "## Machine flags (rows carrying each)",
  "",
  "| Flag | Rows |",
  "| --- | ---: |",
  ...[...flagCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([f, n]) => `| \`${f}\` | ${n} |`),
  "",
].join("\n");

if (opt("debug", false)) {
  const per = {};
  for (const [f, labels] of routeFiles)
    per[appOf(f) ?? "?"] = (per[appOf(f) ?? "?"] ?? 0) + labels.size;
  const reached = {};
  for (const f of reach.keys()) reached[appOf(f) ?? "?"] = (reached[appOf(f) ?? "?"] ?? 0) + 1;
  console.error("router", {
    ...dbgRouter,
    nameFile: dbgRouter.nameFile.size,
    miss: [...dbgRouter.miss].slice(0, 30),
  });
  if (opt("debug") === "screens")
    console.error([...new Set([...routeFiles.values()].flatMap((x) => [...x]))].sort().join("\n"));
  console.error("route labels per app", per, "files reached", reached);
  console.error(
    "baseline keys",
    baseCatalog ? Object.keys(baseCatalog).length : null,
    "now",
    Object.keys(ar).length,
  );
  console.error(
    "website rows",
    count((r) => r.key.startsWith("land:")),
    "sites rows",
    count((r) => r.key.startsWith("sites:")),
  );
  const noScreen = rows.filter((r) => !r.screens.length && r.file);
  const byDir = new Map();
  for (const r of noScreen) {
    const d = r.file.split("/").slice(0, 4).join("/");
    byDir.set(d, (byDir.get(d) ?? 0) + 1);
  }
  console.error(
    "no screen but a file, by dir",
    [...byDir.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25),
  );
  console.error(
    "no file at all",
    count((r) => !r.file),
  );
}
if (checkOnly) console.log(md);
else {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "sheet-ar.csv"), toCsv(HEADER, data));
  writeFileSync(join(outDir, "SUMMARY.md"), md);
  console.log(md);
}
