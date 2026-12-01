import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * The "lane fixtures" block of .gitleaks.toml (handover/reports/gitleaks-lanes-2026-11-17.md): 23 findings of the
 * lane branches, allowed by the EXACT content of the line, for generic-api-key only, never by path. This pins that:
 * the block has no path, commit or stopword allowance; every regex is anchored; each fixture line matches exactly
 * one regex; a one-character variant of any of them matches none (a real key stays caught); and, when gitleaks is
 * installed, the scanner agrees (fixtures pass, a new real-looking key is reported).
 *
 * It also pins the 18 Nov 2026 entries (the gitleaks findings of that day): the one path allowed (this very file, generic-api-key
 * only), the exact anchored values between `# BEGIN exact values` and `# END exact values` (each a literal after its escapes; a
 * one-character variant is not allowed) and the Stripe placeholder words. RED FILE: this file and .gitleaks.toml are on the red
 * list of secret scanning; every change to either is judged by the lead.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const toml = readFileSync(join(root, ".gitleaks.toml"), "utf8");
const block = toml.slice(
  toml.indexOf("# BEGIN lane fixtures"),
  toml.indexOf("# END lane fixtures"),
);
const regexes = [...block.matchAll(/^ {2}'''(.+)''',$/gm)].map((m) => new RegExp(m[1]));

const FIXTURES = [
  'const password = "Correct-horse-battery-7-staple";',
  'keyPrefix: "pk_live_ae1_7Gq2",',
  'file: { key: "dl_wintercamp2026", name: "winter-camp-timetable.pdf", bytes: 248_000 },',
  'key: "img_abcdefgh1234",',
  'const KEY = "pk_live_ae1_7Gq2Hc9LmR4tVx8Nd3Wp6Kb1Ys5Fj0Ta";',
  'key: "img_abcdefgh12",',
  'images: [{ key: "img_abcdefgh12", alt: { en: "Swimmers practising starts" }, people: "none" }],',
  'const KEY = "img_Ab3dEf6hIj9kLm0n";',
  'assert.deepEqual(parseImageRequest("stf_abcdefgh12", "480"), { key: "stf_abcdefgh12", w: 480 });',
  ...[
    "kinds.feats.0.body",
    "kinds.feats.1.body",
    "kinds.feats.2.body",
    "kinds.feats.3.body",
    "kinds.feats.4.body",
    "kinds.feats.5.body",
    "kinds.feats.6.body",
    "v2.cadence.monthly",
    "v2.directions",
    "v2.scheduleCaption",
    "v2.scheduleNone",
  ].map((k) => `"key": "${k}",`),
];

test("the block allows by exact line content for generic-api-key only: no path, commit or stopword", () => {
  assert.ok(block.includes("[[allowlists]]") || toml.includes("[[allowlists]]"));
  const header = toml.slice(
    toml.lastIndexOf("[[allowlists]]", toml.indexOf("# BEGIN lane fixtures")),
    toml.indexOf("# END lane fixtures"),
  );
  assert.match(header, /targetRules = \["generic-api-key"\]/);
  assert.match(header, /regexTarget = "line"/);
  for (const forbidden of [/^\s*paths\s*=/m, /^\s*commits\s*=/m, /^\s*stopwords\s*=/m])
    assert.doesNotMatch(header + block, forbidden);
  assert.equal(regexes.length, 10);
  for (const m of block.matchAll(/^ {2}'''(.+)''',$/gm))
    assert.ok(m[1].startsWith("^\\s*") && m[1].endsWith("\\s*$"), `anchored: ${m[1]}`);
});

test("each of the 20 distinct fixture lines matches exactly one regex", () => {
  assert.equal(FIXTURES.length, 20); // 9 literal lines + 11 words-seed keys (22 file/line pairs: three files share one line)
  for (const line of FIXTURES)
    assert.equal(
      regexes.filter((r) => r.test(`  ${line}`)).length,
      1,
      `${line} matches exactly one regex`,
    );
});

test("a one-character variant of a fixture line, or a new key, matches none (still reported)", () => {
  const variants = FIXTURES.flatMap((l) => [
    l.replace(/(["a-zA-Z0-9])(",?;?\)?\}?\)?;?,?)$/, "X$2"), // last character of the value
    l.replace(/[0-9a-z]/, (c) => (c === "z" ? "y" : "z")), // first alphanumeric character
  ]).filter((v, i) => v !== FIXTURES[Math.floor(i / 2)]);
  assert.ok(variants.length >= FIXTURES.length);
  for (const v of variants)
    assert.equal(regexes.filter((r) => r.test(`  ${v}`)).length, 0, `${v} must not be allowed`);
  for (const k of [
    'const KEY = "pk_live_ae1_7Gq2Hc9LmR4tVx8Nd3Wp6Kb1Ys5Fj0Tb";',
    'const TOKEN = "Zq8Lm2Xv9TnR4wKcYb1Hd5Gf3Jp6Sa0xQe7Vu";',
    'const password = "Correct-horse-battery-8-staple-xyz";',
  ])
    assert.equal(regexes.filter((r) => r.test(k)).length, 0);
});

test("gitleaks (when installed): the fixtures pass, a new real-looking key is reported", () => {
  const which = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (which.status !== 0) return; // not installed here: CI's gitleaks job is the scanner of record
  const dir = mkdtempSync(join(tmpdir(), "gl-"));
  writeFileSync(join(dir, "fixtures.txt"), FIXTURES.map((l) => `  ${l}`).join("\n") + "\n");
  writeFileSync(join(dir, "new.ts"), 'const TOKEN = "Zq8Lm2Xv9TnR4wKcYb1Hd5Gf3Jp6Sa0xQe7Vu";\n');
  const scan = (name) =>
    spawnSync(
      "gitleaks",
      ["dir", join(dir, name), "--config", join(root, ".gitleaks.toml"), "--no-banner", "--redact"],
      { encoding: "utf8" },
    );
  assert.equal(scan("fixtures.txt").status, 0);
  assert.equal(scan("new.ts").status, 1);
});

/* ---- the 18 Nov 2026 entries ---------------------------------------------------------------------------------------- */

const blocks = toml.split("[[allowlists]]").slice(1);
const pathBlock = blocks.find((b) => /^\s*paths\s*=/m.test(b) && b.includes("gitleaks-allowlist"));
const exact = toml.slice(toml.indexOf("# BEGIN exact values"), toml.indexOf("# END exact values"));
const exactBlocks = exact.split("[[allowlists]]").slice(1);
const literal = (regex) => regex.slice(1, -1).replace(/\\(.)/g, "$1"); // "^a\.b$" -> "a.b"
const regexesOf = (b) =>
  [...b.slice(b.indexOf("regexes")).matchAll(/'''(.+?)'''/g)].map((m) => m[1]); // one line or one per line

test("the one path allowed is this test file, for generic-api-key only, with no regex beside it", () => {
  assert.ok(pathBlock, "a block with a paths line names this file");
  assert.equal([...pathBlock.matchAll(/^\s*paths\s*=/gm)].length, 1);
  assert.match(pathBlock, /^targetRules = \["generic-api-key"\]$/m);
  assert.ok(
    pathBlock.includes(
      "paths = ['''^(?:ci/scripts|packages/academorix/cli/__tests__/ci)/gitleaks-allowlist\\.test\\.mjs$''']",
    ),
    "the exact, anchored path: its Window B home and ci/scripts/, where the history before Window B holds it",
  );
  assert.doesNotMatch(pathBlock, /^\s*(regexes|commits|stopwords)\s*=/m);
  // every block that allows a path is scoped to one rule
  for (const b of blocks.filter((x) => /^\s*paths\s*=/m.test(x)))
    assert.match(b, /^targetRules = \["[a-z-]+"\]$/m, "every path block is scoped to one rule");
});

test("the exact-value blocks hold anchored literals for one rule each: no path, commit, stopword or pattern", () => {
  assert.equal(exactBlocks.length, 3);
  const rules = exactBlocks.map((b) => b.match(/^targetRules = \["([a-z-]+)"\]$/m)?.[1]);
  assert.deepEqual(rules, ["generic-api-key", "generic-api-key", "stripe-access-token"]);
  for (const b of exactBlocks)
    assert.doesNotMatch(b, /^\s*(paths|commits|stopwords|regexTarget)\s*=/m);
  const all = exactBlocks.map(regexesOf);
  assert.deepEqual(
    all.map((a) => a.length),
    [1, 7, 1],
  );
  for (const r of all[0].concat(all[1])) {
    assert.ok(r.startsWith("^") && r.endsWith("$"), `anchored: ${r.length} chars`);
    // a literal after its escapes: no wildcard, class, group or alternation
    assert.match(r.slice(1, -1), /^(?:\\.|[A-Za-z0-9_=+/:-])+$/, "an exact string, not a pattern");
  }
  assert.deepEqual(all[2], ["^sk_(live|test)_placeholder$"]);
});

test("each exact value matches itself and no one-character variant of it", () => {
  const values = exactBlocks.slice(0, 2).flatMap(regexesOf);
  assert.equal(values.length, 8);
  const flip = (c) => (c === "z" ? "y" : "z");
  for (const r of values) {
    const re = new RegExp(r);
    const v = literal(r);
    assert.ok(re.test(v), "matches its own value");
    const variants = [
      v + "x",
      v.slice(0, -1),
      flip(v[0]) + v.slice(1),
      v.slice(0, -1) + flip(v.at(-1)),
    ];
    for (const x of variants) assert.ok(!re.test(x), "a variant is not allowed");
  }
  const stripe = new RegExp("^sk_(live|test)_placeholder$");
  // Built at run time: no key-shaped literal sits in this file, so the scan has nothing to report here.
  const sk = (...parts) => parts.join("_");
  for (const ok of [sk("sk", "live", "placeholder"), sk("sk", "test", "placeholder")])
    assert.ok(stripe.test(ok));
  for (const no of [
    sk("sk", "live", "placeholder2"),
    sk("xsk", "live", "placeholder"),
    sk("sk", "prod", "placeholder"),
    sk("sk", "live", "placeholde"),
  ])
    assert.ok(!stripe.test(no));
});

test("gitleaks (when installed): the placeholder words pass, a new Stripe-shaped key is reported", () => {
  const which = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (which.status !== 0) return; // CI's gitleaks job is the scanner of record
  const dir = mkdtempSync(join(tmpdir(), "gl-"));
  const placeholder = ["sk", "live", "placeholder"].join("_");
  const fresh = ["sk", "live", "ReportMe1234567890abcdefg"].join("_"); // built at run time: a new key is still caught
  writeFileSync(join(dir, "placeholder.ts"), `const k = "${placeholder}";\n`);
  writeFileSync(join(dir, "fresh.ts"), `const k = "${fresh}";\n`);
  const scan = (name) =>
    spawnSync(
      "gitleaks",
      ["dir", join(dir, name), "--config", join(root, ".gitleaks.toml"), "--no-banner", "--redact"],
      { encoding: "utf8" },
    );
  assert.equal(scan("placeholder.ts").status, 0);
  assert.equal(scan("fresh.ts").status, 1);
});

test("one old commit is allowed by its full sha, for stripe-access-token only", () => {
  const start = toml.indexOf("# BEGIN old commit");
  const oldBlock = toml.slice(start, toml.indexOf("# END old commit"));
  assert.ok(start !== -1 && oldBlock.includes("[[allowlists]]"), "the old-commit block is there");
  assert.equal(oldBlock.split("[[allowlists]]").length, 2, "one block");
  assert.match(oldBlock, /^targetRules = \["stripe-access-token"\]$/m);
  assert.match(oldBlock, /^commits = \["[0-9a-f]{40}"\]$/m, "exactly one full sha");
  assert.doesNotMatch(oldBlock, /^\s*(paths|regexes|stopwords|regexTarget)\s*=/m);
});

test("gitleaks (when installed and the commit exists here): that commit alone is no longer reported", () => {
  const sha = toml.match(/^commits = \["([0-9a-f]{40})"\]$/m)?.[1];
  const has = spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: root });
  const which = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (!sha || has.status !== 0 || which.status !== 0) return; // a clone without that commit has nothing to scan
  const scan = spawnSync(
    "gitleaks",
    [
      "git",
      "--config",
      join(root, ".gitleaks.toml"),
      "--no-banner",
      "--redact",
      "--log-opts",
      `-1 ${sha}`,
      root,
    ],
    { encoding: "utf8" },
  );
  assert.equal(scan.status, 0);
});
