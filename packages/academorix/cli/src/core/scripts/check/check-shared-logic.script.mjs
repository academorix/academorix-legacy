#!/usr/bin/env node
/*
 * Shared-logic ratchet (front-end sweep piece 4, `@academorix/logic`): two rules, one baseline.
 *
 *   intl           no direct `Intl.*` and no `.toLocaleString()` / `.toLocaleDateString()` /
 *                  `.toLocaleTimeString()` outside the shared helpers. Formatting goes through
 *                  `@academorix/i18n` (`createFormatters`, `useI18n().format`) so a locale, a zone
 *                  and the currency's own digits are decided once. Exempt: `packages/figentra/i18n`
 *                  and `packages/academorix/domain` (they are the shared helpers), and
 *                  `apps/sites/renderer/src/functions/intl.function.ts`, the academy sites' one formatter (the sites are
 *                  library-free and write dates and money by lead decisions A1 and A2: en-GB
 *                  English, Latin digits, "AED 450.00"; CTO 27 Nov 2026). Everywhere else in the
 *                  sites formats through it. Not read: the integrations (`packages/integrations/`),
 *                  plain scripts that run inside Shopify and WordPress, where @academorix/i18n is
 *                  not loaded; they sat in a root integrations/ folder this check never read until
 *                  the owner placed them under packages/ (Window B).
 *   money-div-100  no `/ 100` on money. Money is integer minor units; a currency has 2 or 3
 *                  decimals (BHD, KWD, OMR, JOD), so `/ 100` is wrong for some. Display with
 *                  `formatMoney`, read typed text with `parseMinor` (`@academorix/logic`). A line
 *                  counts when it divides by 100 and names minor or major units or cents; basis points
 *                  and percentages are not money.
 *
 * Today's sites are frozen in `shared-logic-baseline.json` (rule → repo path → count), as in
 * check-query-keys: a file over its baseline (or a new file with any) fails; a file under it fails
 * too, so the baseline only ever shrinks (rerun with `--write`).
 *
 *   node packages/academorix/cli/bin/academorix.mjs check shared-logic <dir> [<dir> …] [--write]
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

// SHARED_LOGIC_ROOT stands in for the repository root in the tests (a temp tree with apps/sites/renderer/…).
const repo = resolve(
  process.env.SHARED_LOGIC_ROOT ?? new URL("../../../../../../..", import.meta.url).pathname,
);
const baselinePath =
  process.env.SHARED_LOGIC_BASELINE ?? join(repo, ".generated/shared-logic-baseline.json");
const args = process.argv.slice(2);
const write = args.includes("--write");
const dirs = args.filter((a) => a !== "--write").map((d) => resolve(d));
if (!dirs.length) {
  console.error("usage: check-shared-logic.mjs <dir> [<dir> …] [--write]");
  process.exit(2);
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  ".turbo",
  "build",
  "coverage",
  "generated",
  "public",
  "scripts",
  "test",
  "tests",
  "__tests__",
  "e2e",
]);
const EXT = /\.(tsx|ts|jsx|mjs|js)$/;
const EXEMPT_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|(\.d\.[cm]?ts$)|(\.config\.[cm]?[jt]s$)/;
const SHARED_HELPER_DIRS = ["packages/figentra/i18n/", "packages/academorix/domain/"];
/** Folders a scanned root holds that this check does not read: code that ships into someone else's platform. */
export const NOT_READ_DIRS = ["packages/integrations/"];
/** A shared helper that is one file: the academy sites' formatter. */
export const SHARED_HELPER_FILES = ["apps/sites/renderer/src/functions/intl.function.ts"];

const INTL =
  /\bIntl\.(?:DateTimeFormat|NumberFormat|RelativeTimeFormat|ListFormat|PluralRules|Collator|DisplayNames|Segmenter)\b|\.toLocale(?:Date|Time)?String\s*\(/g;
const DIV_100 = /\/\s*100(?![\d_.]|\s*[%*])/;
const MONEYISH = /minor|major|cents\b/i;
const NOT_MONEY = /bps|percent|ratio|progress/i;

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Sites per rule in one file's source. */
export function countSites(src) {
  const code = stripComments(src);
  const intl = code.match(INTL)?.length ?? 0;
  const money = code
    .split("\n")
    .filter((l) => DIV_100.test(l) && MONEYISH.test(l) && !NOT_MONEY.test(l)).length;
  return { intl, "money-div-100": money };
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (EXT.test(name) && !EXEMPT_FILE.test(p)) yield p;
  }
}

const RULES = ["intl", "money-div-100"];
const HINT = {
  intl: "format through @academorix/i18n (createFormatters / useI18n().format), not Intl.* or toLocale*String",
  "money-div-100":
    "money is integer minor units with 2 or 3 decimals: use formatMoney / parseMinor, never / 100",
};

const counts = Object.fromEntries(RULES.map((r) => [r, {}]));
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const path = relative(repo, file);
    if (NOT_READ_DIRS.some((d) => path.split(sep).join("/").startsWith(d))) continue;
    const sites = countSites(readFileSync(file, "utf8"));
    for (const rule of RULES) {
      const posix = path.split(sep).join("/");
      if (
        rule === "intl" &&
        (SHARED_HELPER_DIRS.some((d) => posix.startsWith(d)) || SHARED_HELPER_FILES.includes(posix))
      )
        continue;
      if (sites[rule]) counts[rule][path] = sites[rule];
    }
  }
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : {};
const scanned = (path) => dirs.some((d) => resolve(repo, path).startsWith(d + "/"));

if (write) {
  const next = {};
  for (const rule of RULES) {
    const kept = Object.entries(baseline[rule] ?? {}).filter(([p]) => !scanned(p));
    const merged = Object.fromEntries([...kept, ...Object.entries(counts[rule])]);
    next[rule] = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
  }
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + "\n");
  console.log(
    `shared-logic: baseline written (${RULES.map((r) => `${r} ${Object.keys(counts[r]).length} files`).join(", ")})`,
  );
  process.exit(0);
}

const problems = [];
for (const rule of RULES) {
  for (const [p, n] of Object.entries(counts[rule])) {
    const allowed = baseline[rule]?.[p] ?? 0;
    if (n > allowed)
      problems.push(`${p}: ${n} ${rule} site(s), baseline ${allowed}: ${HINT[rule]}`);
  }
  for (const [p, allowed] of Object.entries(baseline[rule] ?? {})) {
    if (scanned(p) && (counts[rule][p] ?? 0) < allowed)
      problems.push(
        `${p}: ${counts[rule][p] ?? 0} ${rule} site(s), baseline ${allowed}: lower the baseline (rerun with --write)`,
      );
  }
}

if (problems.length) {
  console.error(`shared-logic: ${problems.length} finding(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(
  `shared-logic: ok (${RULES.map((r) => `${r} ${Object.keys(counts[r]).length} baselined files`).join(", ")})`,
);
