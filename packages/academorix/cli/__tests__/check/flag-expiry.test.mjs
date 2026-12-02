// node --test packages/academorix/cli/__tests__/check/flag-expiry.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FLAGS_PATH,
  META_PATH,
  TIER_FLAG_KEYS,
  checkFlagExpiry,
  checkFromDisk,
  dayNumber,
  metaProblems,
  parseFlagKeys,
  parseFlagMeta,
  parseOwners,
  summarize,
} from "../../src/core/scripts/check/flag-expiry.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const TODAY = "2026-11-16";

// ---- fixtures, in memory -------------------------------------------------------------------
const FLAGS = `import x from "y";
export const MODULE_FLAGS = {
  // --- academy ---
  structure: { label: "Structure", pilot: true },
  globalIds: {
    label: "Global",
    pilot: false,
    note: "off",
  },
} as const satisfies Record<string, ModuleFlag>;

export const CAPABILITY_FLAGS = {
  /** A note. */
  "ai.engine": {
    label: "AI",
    kind: "capability",
  },
  earlyAccess: offEverywhere("Early", true),
} as const satisfies Record<string, FlagDefinition>;
`;

const META = `export type FlagOwner = "platform" | "ai" | "owner";
export const FLAG_META: Readonly<Record<string, FlagMeta>> = {
  structure: { owner: "platform", permanent: true, reason: "module switch" },
  // a comment between rows
  globalIds: {
    owner: "platform",
    expires: "2027-03-31",
    reason: "waits for the registry",
  },
  "ai.engine": { owner: "ai", permanent: true, reason: "kill switch" },
  earlyAccess: { owner: "owner", expires: "2026-12-31" },
};
`;

const run = (metaText, today = TODAY, flagsText = FLAGS) =>
  checkFlagExpiry({
    flagKeys: parseFlagKeys(flagsText),
    rows: parseFlagMeta(metaText),
    owners: parseOwners(metaText),
    today,
  });
const rules = (list) => list.map((f) => f.rule).sort();

test("flag keys: module and capability entries, quoted or not, in file order", () => {
  assert.deepEqual(
    parseFlagKeys(FLAGS).map((k) => k.key),
    ["structure", "globalIds", "ai.engine", "earlyAccess"],
  );
  assert.equal(parseFlagKeys(FLAGS)[0].line, 4);
});

test("flag keys: fail loudly when an object is missing, empty or repeats a key", () => {
  assert.throws(() => parseFlagKeys("export const MODULE_FLAGS = {\n};"), /holds no flag key/);
  assert.throws(
    () => parseFlagKeys("export const CAPABILITY_FLAGS = {\n  a: 1,\n};"),
    /MODULE_FLAGS.*not found/,
  );
  assert.throws(() => parseFlagKeys(FLAGS.replace("structure:", "globalIds:")), /appears twice/);
  assert.throws(() => parseFlagKeys("export const MODULE_FLAGS = {\n  a: 1,\n"), /not closed/);
});

test("meta rows: plain strings and true, comments allowed, line numbers kept", () => {
  const rows = parseFlagMeta(META);
  assert.deepEqual(
    rows.map((r) => r.key),
    ["structure", "globalIds", "ai.engine", "earlyAccess"],
  );
  assert.deepEqual(rows[0].fields, { owner: "platform", permanent: true, reason: "module switch" });
  assert.equal(rows[1].fields.expires, "2027-03-31");
  assert.equal(rows[0].line, 3);
  assert.deepEqual(parseOwners(META), ["platform", "ai", "owner"]);
});

test("meta rows: fail loudly on a computed value, a missing object or a repeated row", () => {
  assert.throws(() => parseFlagMeta("export const OTHER = {};"), /FLAG_META/);
  assert.throws(
    () => parseFlagMeta('export const FLAG_META = { a: { owner: "x" + "y" } };'),
    /expected "," or "}" in the row of a/,
  );
  assert.throws(
    () => parseFlagMeta("export const FLAG_META = { a: { owner: make() } };"),
    /not a plain string or true/,
  );
  assert.throws(
    () => parseFlagMeta("export const FLAG_META = { a: { owner: `x` } };"),
    /not a plain string or true/,
  );
  assert.throws(
    () => parseFlagMeta('export const FLAG_META = { a: { owner: "x" }'),
    /not closed|expected/,
  );
  assert.throws(
    () => parseFlagMeta('export const FLAG_META = { a: { owner: "x" }, a: { owner: "y" } };'),
    /appears twice/,
  );
  assert.throws(() => parseOwners("export const FLAG_META = {};"), /FlagOwner/);
});

test("a clean fixture has no findings", () => {
  assert.deepEqual(run(META), []);
});

test("flag-without-meta (warn) names the flag and its line in flags.ts", () => {
  const meta = META.replace(/ {2}"ai\.engine".*\n/, "");
  const list = run(meta);
  assert.deepEqual(rules(list), ["flag-without-meta"]);
  assert.equal(list[0].severity, "warn");
  assert.equal(list[0].path, FLAGS_PATH);
  assert.match(list[0].message, /ai\.engine/);
  assert.equal(list[0].blocking, false);
});

test("meta-without-flag (warn) names the row and its line in flags.meta.ts", () => {
  const meta = META.replace(
    "};\n",
    '  ghost: { owner: "ai", permanent: true, reason: "x" },\n};\n',
  );
  const list = run(meta);
  assert.deepEqual(rules(list), ["meta-without-flag"]);
  assert.equal(list[0].severity, "warn");
  assert.equal(list[0].path, META_PATH);
  assert.match(list[0].message, /ghost/);
});

test("flag-expired (warn) is strictly before today; the day itself is not expired", () => {
  const meta = META.replace("2026-12-31", "2026-11-15");
  const list = run(meta);
  assert.deepEqual(rules(list), ["flag-expired"]);
  assert.equal(list[0].severity, "warn");
  assert.match(list[0].message, /earlyAccess.*expired on 2026-11-15, 1 day ago/);
  assert.deepEqual(rules(run(META.replace("2026-12-31", TODAY))), ["flag-expires-soon"]);
});

test("flag-expires-soon (info) covers 0 to 30 days and not 31", () => {
  const soon = run(META.replace("2026-12-31", "2026-12-16"));
  assert.deepEqual(rules(soon), ["flag-expires-soon"]);
  assert.equal(soon[0].severity, "info");
  assert.match(soon[0].message, /in 30 days/);
  assert.deepEqual(run(META.replace("2026-12-31", "2026-12-17")), []);
});

test("a fixed clock decides: the same files age as the date moves", () => {
  assert.deepEqual(run(META, "2026-11-16"), []);
  assert.deepEqual(rules(run(META, "2026-12-10")), ["flag-expires-soon"]);
  assert.deepEqual(rules(run(META, "2027-01-01")), ["flag-expired"]);
  assert.deepEqual(rules(run(META, "2027-04-01")), ["flag-expired", "flag-expired"]);
  assert.throws(() => run(META, "tomorrow"), /--today/);
});

test("meta-invalid (error): neither, both, permanent without reason, bad date, unknown owner", () => {
  const cases = [
    ['{ owner: "ai" }', /neither/],
    ['{ owner: "ai", expires: "2027-01-01", permanent: true, reason: "x" }', /both/],
    ['{ owner: "ai", permanent: true }', /without a `reason`/],
    ['{ owner: "ai", permanent: true, reason: "  " }', /without a `reason`/],
    ['{ owner: "ai", expires: "2027-02-30" }', /not a real YYYY-MM-DD/],
    ['{ owner: "ai", expires: "31/12/2026" }', /not a real YYYY-MM-DD/],
    ['{ owner: "Alice", expires: "2027-01-01" }', /not one of platform, ai, owner/],
    ['{ expires: "2027-01-01" }', /not one of/],
    ['{ owner: "ai", expires: "2027-01-01", mood: "x" }', /unknown field `mood`/],
  ];
  for (const [row, pattern] of cases) {
    const list = run(META.replace(/ {2}earlyAccess:.*\n/, `  earlyAccess: ${row},\n`));
    const bad = list.filter((f) => f.rule === "meta-invalid");
    assert.ok(bad.length >= 1, row);
    assert.ok(
      bad.every((f) => f.severity === "error" && f.blocking === false),
      row,
    );
    assert.match(bad.map((f) => f.message).join(" "), pattern, row);
  }
  assert.deepEqual(metaProblems({ owner: "ai", permanent: true, reason: "x" }, ["ai"]), []);
});

test("an invalid row raises no expiry finding on top", () => {
  const meta = META.replace('expires: "2026-12-31"', 'expires: "2026-12-31", permanent: true');
  const own = run(meta, "2027-06-01").filter((f) => f.message.includes("earlyAccess"));
  assert.ok(own.length >= 1);
  assert.ok(own.every((f) => f.rule === "meta-invalid"));
});

test("dayNumber accepts real days only", () => {
  assert.equal(dayNumber("2026-12-31") - dayNumber("2026-12-30"), 1);
  for (const bad of ["2026-13-01", "2026-02-30", "2026-1-1", "", null, 5, "2026-12-31T00:00"])
    assert.equal(dayNumber(bad), null, String(bad));
});

test("summary counts permanent and expiring per owner", () => {
  const s = summarize(parseFlagMeta(META));
  assert.equal(s.total, 4);
  assert.equal(s.permanent, 2);
  assert.equal(s.expiring, 2);
  assert.deepEqual(s.byOwner, {
    ai: { permanent: 1, expiring: 0 },
    owner: { permanent: 0, expiring: 1 },
    platform: { permanent: 1, expiring: 1 },
  });
});

test("the tierFlags() spread stands for the four model tier flags, at the spread's line", () => {
  const keys = parseFlagKeys(FLAGS.replace("  structure: {", "  ...tierFlags(),\n  structure: {"));
  assert.deepEqual(
    keys.slice(0, 4).map((k) => k.key),
    TIER_FLAG_KEYS,
  );
  assert.ok(keys.slice(0, 4).every((k) => k.line === 4));
  assert.equal(keys[4].key, "structure");
});

test("TIER_FLAG_KEYS is MODEL_TIER_FLAG of bedrock-offers.ts, in its order", () => {
  const file = join(root, "packages/academorix/api/src/core/platform/bedrock-offers.ts");
  if (!existsSync(file)) return;
  const body = /export const MODEL_TIER_FLAG = \{([^}]*)\}/.exec(readFileSync(file, "utf8"))?.[1];
  assert.ok(body, "MODEL_TIER_FLAG not found");
  assert.deepEqual(
    [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    TIER_FLAG_KEYS,
  );
});

test("the real files: every flag has a valid row, and no row is left over", () => {
  if (!existsSync(join(root, FLAGS_PATH)) || !existsSync(join(root, META_PATH))) return;
  const { rows, findings } = checkFromDisk({ root, today: TODAY });
  for (const rule of ["flag-without-meta", "meta-without-flag", "meta-invalid"])
    assert.deepEqual(
      findings.filter((f) => f.rule === rule).map((f) => f.message),
      [],
      rule,
    );
  assert.ok(rows.length > 100);
  const keys = parseFlagKeys(readFileSync(join(root, FLAGS_PATH), "utf8")).map((k) => k.key);
  assert.deepEqual(
    rows.map((r) => r.key),
    keys,
    "rows are in the same order as flags.ts",
  );
});
