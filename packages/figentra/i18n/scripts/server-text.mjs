#!/usr/bin/env node
/*
 * Server text — `pnpm --filter @academorix/i18n server-text [--write]`.
 *
 * Finds the English sentences services and the shared validators emit — `APIError.*("…")`,
 * `new ApiError(code, "…")`, notification producers' copy and the domain / forms validators'
 * sentences — and compares them with locales/en/server.json (`${…}` becomes `{p0}`, `{p1}`…).
 * Lists the ones the catalog lacks (a warning: each must get its `ar` and `ru` text);
 * `--write` adds them to the English catalog so `check` then flags the missing translations.
 * Heuristic by design: a sentence the scan misses simply stays English in the UI.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..", "..");
const write = process.argv.includes("--write");
const git = (...args) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
const SKIP =
  /\.(test|spec|fit)\.tsx?$|\/scripts\/|dev-seed|demo-|\/generated\/|contract-scenarios|__recorded__|\.d\.ts$|\/migrations\//;
const files = (...globs) => git("ls-files", ...globs).filter((f) => !SKIP.test(f));
const code = (f) =>
  readFileSync(join(root, f), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const found = new Set();
const add = (text) => {
  const t = text.trim();
  if (!/ /.test(t) || !/[A-Za-z]{2}/.test(t)) return;
  if (/[{}]/.test(t.replace(/\{p\d+\}/g, ""))) return; // literal braces never reach the UI
  if (/https?:|@[a-z]|\.(csv|pdf|json|png)\b/.test(t)) return;
  if (/\{p\d+\}/.test(t) && (t.replace(/\{p\d+\}/g, "").match(/[A-Za-z]/g) ?? []).length < 4)
    return;
  found.add(t);
};

/** The JS string literal starting at `i` (quotes or backticks; `${…}` → `{pN}`), or null. */
function literal(s, i) {
  const q = s[i];
  if (!`"'\``.includes(q)) return null;
  let j = i + 1;
  let t = "";
  let n = 0;
  while (j < s.length) {
    const c = s[j];
    if (c === "\\") {
      t += s[j + 1] === "n" ? "\n" : s[j + 1];
      j += 2;
    } else if (c === q) return [t, j + 1];
    else if (q === "`" && c === "$" && s[j + 1] === "{") {
      let depth = 1;
      for (j += 2; j < s.length && depth; j++) depth += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
      t += `{p${n++}}`;
    } else if (q !== "`" && c === "\n") return null;
    else {
      t += c;
      j++;
    }
  }
  return null;
}

/** Every literal in `s` that `keep(text, before)` accepts. */
function scan(s, keep) {
  for (let i = 0; i < s.length; i++) {
    if (!`"'\``.includes(s[i])) continue;
    const r = literal(s, i);
    if (!r) continue;
    if (keep(r[0], s.slice(Math.max(0, i - 40), i))) add(r[0]);
    i = r[1] - 1;
  }
}

// 1. API errors.
for (const f of files("services/**/*.ts", "packages/academorix/api/src/**/*.ts")) {
  const s = readFileSync(join(root, f), "utf8");
  for (const re of [/APIError\.\w+\(\s*/g, /new (?:Http)?ApiError\(\s*"[a-z_]+",\s*/g])
    for (const m of s.matchAll(re)) {
      const r = literal(s, m.index + m[0].length);
      if (r) add(r[0]);
    }
}
// 2. Notification producers and digests: their sentence-like literals are push / in-app copy.
const SENTENCE = /^[A-Z][a-z’']*(?:[ -][A-Za-z0-9’'(){}#%.,:;—–/+&-]+)+[.!?]?$/;
const producers = [
  ...git("grep", "-lE", "notificationIntent\\(|emitIntents\\(|deliverIntent\\(", "--", "services"),
  "services/insights/reports/weekly-digest.ts",
].filter((f) => !SKIP.test(f));
for (const f of producers)
  scan(
    code(f),
    (t, before) =>
      !/(log|warn|error|info|debug)\(\s*$|import\s[^;]*$|from\s*$|path:\s*$|key:\s*$|===?\s*$/.test(
        before,
      ) &&
      t.length >= 5 &&
      SENTENCE.test(t.replace(/\{p\d+\}/g, "X")),
  );
// 3. Shared validators and labels (they run on the server, so their sentences reach the UI).
const LABEL = /^[A-Z][a-z]+ [a-z]/;
for (const f of files(
  "packages/academorix/domain/src/**/*.ts",
  "packages/figentra/forms/src/**/*.ts",
))
  scan(
    code(f),
    (t, before) =>
      !/import\s[^;]*$|from\s*$|require\($|\[\s*$|key:\s*$|id:\s*$|kind:\s*$|[=!]==?\s*$|case\s*$/.test(
        before,
      ) &&
      t.length >= 6 &&
      (SENTENCE.test(t.replace(/\{p\d+\}/g, "X")) || LABEL.test(t)) &&
      !/^[A-Z][a-z]+[A-Z]|^[A-Z_]+$/.test(t),
  );

const catalogPath = join(pkg, "locales/en/server.json");
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const known = new Set(Object.values(catalog));
const missing = [...found].filter((t) => !known.has(t)).sort();
for (const t of missing) console.warn(`  ! not in locales/en/server.json: ${JSON.stringify(t)}`);
console.log(`${found.size} server sentences, ${missing.length} not in the catalog`);

if (write && missing.length) {
  const slug = (t) =>
    t
      .toLowerCase()
      .replace(/\{p\d+\}/g, "x")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .split("_")
      .slice(0, 8)
      .join("_")
      .slice(0, 56) || "text";
  for (const t of missing) {
    let key = `server.${slug(t)}`;
    for (let n = 2; key in catalog; n++) key = `server.${slug(t)}_${n}`;
    catalog[key] = t;
  }
  const sorted = Object.fromEntries(
    Object.entries(catalog).sort(([, a], [, b]) => a.toLowerCase().localeCompare(b.toLowerCase())),
  );
  writeFileSync(catalogPath, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`Added ${missing.length} to locales/en/server.json — translate them in ar/ and ru/.`);
}
