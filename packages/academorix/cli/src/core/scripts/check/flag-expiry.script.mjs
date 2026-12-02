#!/usr/bin/env node
// Feature flags carry an owner and an expiry date (platform foundations, F8).
//
//   pnpm academorix check flags                      report, text
//   pnpm academorix check flags --format json        the findings document (lib/findings.mjs)
//   pnpm academorix check flags --today 2026-12-01   use this date as today (default: the system date)
//
// Reads two files as text, with no TypeScript and no workspace install:
//   packages/academorix/api/src/core/flags.ts       the flag keys (MODULE_FLAGS and CAPABILITY_FLAGS)
//   packages/academorix/api/src/core/flags.meta.ts  one row per key: owner, expires or permanent, reason
//
// Rules (check id "flag-expiry"; report-only, nothing here is blocking):
//   flag-without-meta   warn   a flag key has no row
//   meta-without-flag   warn   a row names no flag
//   flag-expired        warn   `expires` is before today
//   flag-expires-soon   info   `expires` is within 30 days
//   meta-invalid        error  neither or both of expires / permanent, permanent without a
//                              reason, a date that is not a real YYYY-MM-DD day, an unknown owner
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "../../check/functions/findings.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

export const FLAGS_PATH = "packages/academorix/api/src/core/flags.ts";
export const META_PATH = "packages/academorix/api/src/core/flags.meta.ts";
export const SOON_DAYS = 30;
const CHECK = "flag-expiry";

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const DAY = 86_400_000;

/** `YYYY-MM-DD` that is a real calendar day, else null. Returns the UTC day number. */
export function dayNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return Math.round(ms / DAY);
}

/** Today as `YYYY-MM-DD` (UTC). Only the command line uses the system clock. */
export const systemToday = () => new Date().toISOString().slice(0, 10);

/**
 * The keys the `...tierFlags(),` spread in CAPABILITY_FLAGS adds (one string flag per model tier,
 * `MODEL_TIER_FLAG` in bedrock-offers.ts; a test pins this list to that map). The parser reads text,
 * so it cannot run the spread; it lists the keys here, at the spread's line.
 */
export const TIER_FLAG_KEYS = [
  "ai.model.deep",
  "ai.model.main",
  "ai.model.fast",
  "ai.model.vision",
];

/**
 * The flag keys in flags.ts, in file order: the entries at two-space indent inside
 * `export const MODULE_FLAGS = {` and `export const CAPABILITY_FLAGS = {`, with the `...tierFlags(),`
 * spread expanded to `TIER_FLAG_KEYS`.
 * Throws when either object is missing or holds no key.
 */
export function parseFlagKeys(text) {
  const lines = text.split("\n");
  const heads = {
    MODULE_FLAGS: /^export const MODULE_FLAGS\b[^=]*=\s*\{\s*$/,
    CAPABILITY_FLAGS: /^export const CAPABILITY_FLAGS\b[^=]*=\s*\{\s*$/,
  };
  const keys = [];
  for (const [name, head] of Object.entries(heads)) {
    const start = lines.findIndex((l) => head.test(l));
    if (start < 0) throw new Error(`${FLAGS_PATH}: \`export const ${name} = {\` not found`);
    let count = 0;
    let closed = false;
    for (let i = start + 1; i < lines.length; i += 1) {
      if (lines[i].startsWith("}")) {
        closed = true;
        break;
      }
      if (/^ {2}\.\.\.tierFlags\(\),\s*$/.test(lines[i])) {
        for (const key of TIER_FLAG_KEYS) {
          keys.push({ key, line: i + 1 });
          count += 1;
        }
        continue;
      }
      const m = /^ {2}(?:"([^"\\]+)"|([A-Za-z_$][A-Za-z0-9_$]*)):\s/.exec(lines[i]);
      if (m) {
        keys.push({ key: m[1] ?? m[2], line: i + 1 });
        count += 1;
      }
    }
    if (!closed) throw new Error(`${FLAGS_PATH}: ${name} is not closed`);
    if (!count) throw new Error(`${FLAGS_PATH}: ${name} holds no flag key`);
  }
  const seen = new Set();
  for (const { key } of keys) {
    if (seen.has(key)) throw new Error(`${FLAGS_PATH}: flag key "${key}" appears twice`);
    seen.add(key);
  }
  return keys;
}

/** The owners the `FlagOwner` union of flags.meta.ts allows. Throws when it is not there. */
export function parseOwners(text) {
  const m = /export type FlagOwner\s*=([^;]*);/.exec(text);
  if (!m) throw new Error(`${META_PATH}: \`export type FlagOwner = ...;\` not found`);
  const owners = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  if (!owners.length) throw new Error(`${META_PATH}: FlagOwner lists no owner`);
  return owners;
}

/**
 * The rows of `export const FLAG_META ... = { ... };` in flags.meta.ts, as
 * [{ key, line, fields: { owner, expires, permanent, reason, removal } }] in file order.
 * A field value is a plain string literal or `true`. Throws on anything else.
 */
export function parseFlagMeta(text) {
  const head = /export\s+const\s+FLAG_META\b[^=]*=\s*\{/.exec(text);
  if (!head) throw new Error(`${META_PATH}: \`export const FLAG_META = {\` not found`);
  let i = head.index + head[0].length;
  const lineAt = (pos) => text.slice(0, pos).split("\n").length;
  const fail = (what) => {
    throw new Error(`${META_PATH}: ${what} at line ${lineAt(i)}`);
  };
  const skip = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i += 1;
      if (text.startsWith("//", i)) {
        while (i < text.length && text[i] !== "\n") i += 1;
      } else if (text.startsWith("/*", i)) {
        const end = text.indexOf("*/", i + 2);
        if (end < 0) fail("unterminated comment");
        i = end + 2;
      } else return;
    }
  };
  const name = () => {
    if (text[i] === '"') return str();
    const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(text.slice(i, i + 120));
    if (!m) fail("expected a name");
    i += m[0].length;
    return m[0];
  };
  const str = () => {
    let j = i + 1;
    let out = "";
    while (j < text.length && text[j] !== '"') {
      if (text[j] === "\\" || text[j] === "\n") fail("string is not a plain literal");
      out += text[j];
      j += 1;
    }
    if (text[j] !== '"') fail("unterminated string");
    i = j + 1;
    return out;
  };
  const expect = (ch) => {
    skip();
    if (text[i] !== ch) fail(`expected "${ch}"`);
    i += 1;
  };
  const rows = [];
  for (;;) {
    skip();
    if (i >= text.length) fail("FLAG_META is not closed");
    if (text[i] === "}") break;
    const line = lineAt(i);
    const key = name();
    expect(":");
    expect("{");
    const fields = {};
    for (;;) {
      skip();
      if (text[i] === "}") {
        i += 1;
        break;
      }
      const field = name();
      expect(":");
      skip();
      if (text[i] === '"') fields[field] = str();
      else if (text.startsWith("true", i) && !/[A-Za-z0-9_$]/.test(text[i + 4] ?? "")) {
        fields[field] = true;
        i += 4;
      } else fail(`the value of ${key}.${field} is not a plain string or true`);
      skip();
      if (text[i] === ",") i += 1;
      else if (text[i] !== "}") fail(`expected "," or "}" in the row of ${key}`);
    }
    skip();
    if (text[i] === ",") i += 1;
    else if (text[i] !== "}") fail(`expected "," after the row of ${key}`);
    rows.push({ key, line, fields });
  }
  if (!rows.length) throw new Error(`${META_PATH}: FLAG_META is empty`);
  const seen = new Set();
  for (const { key, line } of rows) {
    if (seen.has(key)) throw new Error(`${META_PATH}: row "${key}" appears twice (line ${line})`);
    seen.add(key);
  }
  return rows;
}

const FIELDS = ["owner", "expires", "permanent", "reason", "removal"];

/** The problems with one row, as sentences. Empty when the row is fine. */
export function metaProblems(fields, owners) {
  const out = [];
  for (const f of Object.keys(fields))
    if (!FIELDS.includes(f)) out.push(`has an unknown field \`${f}\``);
  if (typeof fields.owner !== "string" || !owners.includes(fields.owner))
    out.push(`has an owner that is not one of ${owners.join(", ")}`);
  const hasExpires = fields.expires !== undefined;
  const hasPermanent = fields.permanent !== undefined;
  if (hasExpires === hasPermanent)
    out.push(
      hasExpires
        ? "has both `expires` and `permanent`; it needs exactly one"
        : "has neither `expires` nor `permanent`; it needs exactly one",
    );
  if (hasExpires && dayNumber(fields.expires) === null)
    out.push("has an `expires` that is not a real YYYY-MM-DD date");
  if (hasPermanent && fields.permanent !== true)
    out.push("has `permanent` set to something other than true");
  if (hasPermanent && !(typeof fields.reason === "string" && fields.reason.trim()))
    out.push("is permanent without a `reason`");
  return out;
}

/**
 * The findings for the two files' text. Pure: the date is an argument.
 *   flagKeys  [{ key, line }] from parseFlagKeys
 *   rows      [{ key, line, fields }] from parseFlagMeta
 *   owners    the allowed owners from parseOwners
 *   today     `YYYY-MM-DD`
 */
export function checkFlagExpiry({ flagKeys, rows, owners, today }) {
  const now = dayNumber(today);
  if (now === null) throw new Error(`--today must be a real YYYY-MM-DD date, got "${today}"`);
  const out = [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const flagSet = new Set(flagKeys.map((f) => f.key));
  for (const { key, line } of flagKeys)
    if (!byKey.has(key))
      out.push(
        finding({
          check: CHECK,
          rule: "flag-without-meta",
          severity: "warn",
          path: FLAGS_PATH,
          line,
          message: `Flag \`${key}\` has no row in flags.meta.ts, so it has no owner and no expiry.`,
          fix: `Add a \`${key}\` row to ${META_PATH}.`,
        }),
      );
  for (const { key, line, fields } of rows) {
    if (!flagSet.has(key))
      out.push(
        finding({
          check: CHECK,
          rule: "meta-without-flag",
          severity: "warn",
          path: META_PATH,
          line,
          message: `The row \`${key}\` names a flag that flags.ts does not define.`,
          fix: "Remove the row, or fix the key.",
        }),
      );
    const problems = metaProblems(fields, owners);
    for (const problem of problems)
      out.push(
        finding({
          check: CHECK,
          rule: "meta-invalid",
          severity: "error",
          path: META_PATH,
          line,
          message: `The row \`${key}\` ${problem}.`,
          fix: "Give it an owner and exactly one of `expires` or `permanent: true` with a `reason`.",
        }),
      );
    const due = dayNumber(fields.expires);
    if (problems.length || due === null) continue;
    const left = due - now;
    const owner = fields.owner;
    if (left < 0)
      out.push(
        finding({
          check: CHECK,
          rule: "flag-expired",
          severity: "warn",
          path: META_PATH,
          line,
          message: `Flag \`${key}\` (owner ${owner}) expired on ${fields.expires}, ${-left} day${left === -1 ? "" : "s"} ago.`,
          fix: fields.removal
            ? `Retire it (${fields.removal}), turn it on for good, or move the date with a reason.`
            : "Retire it, turn it on for good, or move the date with a reason.",
        }),
      );
    else if (left <= SOON_DAYS)
      out.push(
        finding({
          check: CHECK,
          rule: "flag-expires-soon",
          severity: "info",
          path: META_PATH,
          line,
          message: `Flag \`${key}\` (owner ${owner}) expires on ${fields.expires}, in ${left} day${left === 1 ? "" : "s"}.`,
        }),
      );
  }
  return out;
}

/** { total, permanent, expiring, byOwner: { owner: { permanent, expiring } } } for the rows. */
export function summarize(rows) {
  const byOwner = {};
  let permanent = 0;
  let expiring = 0;
  for (const { fields } of rows) {
    const o = (byOwner[fields.owner] ??= { permanent: 0, expiring: 0 });
    if (fields.permanent === true) {
      permanent += 1;
      o.permanent += 1;
    } else if (fields.expires !== undefined) {
      expiring += 1;
      o.expiring += 1;
    }
  }
  const sorted = Object.fromEntries(Object.entries(byOwner).sort(([a], [b]) => byCodePoint(a, b)));
  return { total: rows.length, permanent, expiring, byOwner: sorted };
}

/** Read both files from a repository root and return the findings. */
export function checkFromDisk({ root: repoRoot = root, today = systemToday() } = {}) {
  const flagsText = readFileSync(join(repoRoot, FLAGS_PATH), "utf8");
  const metaText = readFileSync(join(repoRoot, META_PATH), "utf8");
  const rows = parseFlagMeta(metaText);
  return {
    rows,
    findings: checkFlagExpiry({
      flagKeys: parseFlagKeys(flagsText),
      rows,
      owners: parseOwners(metaText),
      today,
    }),
  };
}

export const filesExist = (repoRoot = root) =>
  existsSync(join(repoRoot, FLAGS_PATH)) && existsSync(join(repoRoot, META_PATH));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--today");
  const today =
    i >= 0 ? argv[i + 1] : (argv.find((a) => a.startsWith("--today="))?.slice(8) ?? systemToday());
  try {
    const { rows, findings } = checkFromDisk({ today });
    const code = report(findings, { argv });
    const s = summarize(rows);
    const json = argv.includes("--format") && argv[argv.indexOf("--format") + 1] === "json";
    if (!json && !argv.includes("--format=json"))
      console.log(`${s.total} flags: ${s.permanent} permanent, ${s.expiring} expiring`);
    process.exit(code);
  } catch (error) {
    console.error(String(error.message));
    process.exit(1);
  }
}
