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
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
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
