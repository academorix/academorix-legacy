// Academorix file contract:
// Purpose: proves `structure replay --onto`: a development range is carried onto a restructured tree through the move map (renamed files merged three-way at their new place, new files placed where their folder's files went, tests by the tests' vote, deletions followed), development's side wins where both changed a line and the spot is listed, the rewriter re-points what the carried lines name, every carried file holds development's lines, a file the restructure deleted is listed, a second run writes nothing, and the transplant refuses a dirty tree or the wrong commit.
// Boundary: builds throwaway git repositories under the OS temp directory; never touches the real repository.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import {
  REGENERATED,
  developmentLines,
  isTest,
  lineShare,
  mergeJson,
  mergeTheirsWins,
  moveMap,
  parseNameStatus,
  rewritePathTokens,
  stem,
  transplant,
  unitOf,
} from "../../src/core/structure/functions/replay-onto.function.mjs";

const root = mkdtempSync(join(tmpdir(), "replay-onto-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const git = (repo, ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

const write = (repo, files) => {
  for (const [p, t] of Object.entries(files)) {
    if (t === null) {
      git(repo, "rm", "-q", p);
      continue;
    }
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), t);
  }
  git(repo, "add", "-A");
};

const PRICE = [
  "// price helpers",
  'import { rate } from "./rate";',
  "",
  "export function price(n: number) {",
  "  return n * rate;",
  "}",
  "",
  "export function label(n: number) {",
  "  return `${price(n)} AED`;",
  "}",
  "",
  "export function round(n: number) {",
  "  return Math.round(n);",
  "}",
  "",
].join("\n");

const TEST = [
  'import { price } from "./price";',
  "",
  "// one unit, two units, ten units",
  "export const one = price(1);",
  "export const two = price(2);",
  "export const ten = price(10);",
  "",
].join("\n");

/**
 * The base commit (a small app at the old layout), the restructure on it (src/lib -> src/functions, tests to
 * __tests__, a comment rewritten) and a development branch from the base (a changed function, a line both changed,
 * a new helper and its test, a deleted file, a doc that names a moved file).
 */
function history() {
  const repo = join(root, `r${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay-test@example.invalid");
  write(repo, {
    "app/src/lib/price.ts": PRICE,
    "app/src/lib/rate.ts": "export const rate = 2;\n",
    "app/src/lib/old.ts": "export const old = 1;\n",
    "app/src/lib/price.test.ts": TEST,
    "app/src/main.ts": 'import { price } from "./lib/price";\nexport const m = price(2);\n',
    "app/README.md": "Prices: app/src/lib/price.ts.\n",
  });
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  write(repo, {
    "app/src/lib/price.ts": PRICE.replace(
      "// price helpers",
      "// price helpers (VAT inclusive)",
    ).replace("  return Math.round(n);", "  return Math.round(n * 100) / 100;"),
    "app/src/lib/vat.ts": 'import { rate } from "./rate";\nexport const vat = rate / 10;\n',
    "app/src/lib/vat.test.ts": 'import { vat } from "./vat";\nexport const v = vat;\n',
    "app/src/lib/old.ts": null,
    "app/README.md": "Prices: app/src/lib/price.ts.\nVAT: app/src/lib/rate.ts.\n",
  });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "restructured", base);
  mkdirSync(join(repo, "app/src/functions/__tests__"), { recursive: true });
  git(repo, "mv", "app/src/lib/price.ts", "app/src/functions/price.ts");
  git(repo, "mv", "app/src/lib/rate.ts", "app/src/functions/rate.ts");
  git(repo, "mv", "app/src/lib/old.ts", "app/src/functions/old.ts");
  git(repo, "mv", "app/src/lib/price.test.ts", "app/src/functions/__tests__/price.test.ts");
  write(repo, {
    "app/src/functions/price.ts": PRICE.replace("// price helpers", "// price helpers (functions)"),
    "app/src/functions/__tests__/price.test.ts": TEST.replace('"./price"', '"../price"'),
    "app/src/main.ts": 'import { price } from "./functions/price";\nexport const m = price(2);\n',
    "app/README.md": "Prices: app/src/functions/price.ts.\n",
  });
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  return { repo, base, to, onto };
}

test("name-status parsing and test files", () => {
  assert.deepEqual(parseNameStatus("M\0a\0R087\0b\0c\0D\0d\0"), [
    { status: "M", path: "a" },
    { status: "R", score: 87, from: "b", to: "c" },
    { status: "D", path: "d" },
  ]);
  assert.ok(isTest("a/b.test.ts") && isTest("a/__tests__/x.ts") && isTest("w/test/x.json"));
  assert.ok(!isTest("a/contest.ts"));
});

test("three-way merge: clean changes from both sides, development wins a line both changed", () => {
  const base = "a\nb\nc\nd\ne\n";
  const clean = mergeTheirsWins("A\nb\nc\nd\ne\n", base, "a\nb\nc\nd\nE\n");
  assert.deepEqual(clean, { text: "A\nb\nc\nd\nE\n", spots: [] });
  const both = mergeTheirsWins("a\nB1\nc\nd\ne\n", base, "a\nB2\nc\nd\ne\n");
  assert.equal(both.text, "a\nB2\nc\nd\ne\n");
  assert.deepEqual(both.spots, [
    { line: 2, ours: "B1\n", base: "b\n", theirs: "B2\n", result: "B2\n" },
  ]);
  // the restructure removed a block, development changed one line in it: the block stays removed, the line joins
  const removed = mergeTheirsWins("a\nNEW\ne\n", base, "a\nb\nC\nd\ne\n");
  assert.equal(removed.text, "a\nNEW\nC\ne\n");
  assert.equal(removed.spots.length, 1);
  // development added a line next to a line the restructure changed: both kept, no spot
  const beside = mergeTheirsWins("a\nB1\nc\nd\ne\n", base, "a\nb\nb2\nc\nd\ne\n");
  assert.deepEqual(beside, { text: "a\nB1\nb2\nc\nd\ne\n", spots: [] });
  // merged once more, nothing is added twice
  assert.deepEqual(mergeTheirsWins(beside.text, base, "a\nb\nb2\nc\nd\ne\n"), {
    text: beside.text,
    spots: [],
  });
  assert.deepEqual(mergeTheirsWins(removed.text, base, "a\nb\nC\nd\ne\n"), {
    text: removed.text,
    spots: [],
  });
  assert.deepEqual(mergeTheirsWins("x\n", "x\n", "y\n"), { text: "y\n", spots: [] });
  assert.deepEqual(mergeTheirsWins("y\n", "x\n", "y\n"), { text: "y\n", spots: [] });
});

test("development lines and the path rewrite touch only what development wrote", () => {
  const lines = developmentLines("keep\nold line\n", "keep\nnew app/src/lib/rate.ts line\n");
  assert.deepEqual([...lines], ["new app/src/lib/rate.ts line"]);
  const moves = new Map([["app/src/lib/rate.ts", "app/src/functions/rate.ts"]]);
  const r = rewritePathTokens(
    "keep app/src/lib/rate.ts\nnew app/src/lib/rate.ts line\n",
    lines,
    moves,
  );
  assert.equal(r.text, "keep app/src/lib/rate.ts\nnew app/src/functions/rate.ts line\n");
  assert.deepEqual(r.rewrites, [["app/src/lib/rate.ts", "app/src/functions/rate.ts"]]);
});

test("the move map: renames, deletions, and a new file placed by its folder's vote", () => {
  const h = history();
  const map = moveMap(h.repo, h.base, h.onto);
  assert.equal(map.renamed.get("app/src/lib/rate.ts"), "app/src/functions/rate.ts");
  assert.equal(map.place("app/src/main.ts").to, "app/src/main.ts");
  assert.equal(map.place("app/src/lib/vat.ts").to, "app/src/functions/vat.ts");
  assert.equal(map.place("app/src/lib/vat.test.ts").to, "app/src/functions/__tests__/vat.test.ts");
  assert.equal(map.place("app/src/lib/deep/x.ts").to, "app/src/functions/deep/x.ts");
});

test("transplant: carried, merged, placed, rewritten, proved; the second run writes nothing", () => {
  const h = history();
  const r = transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to: h.to });
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.stale, []);
  const price = readFileSync(join(h.repo, "app/src/functions/price.ts"), "utf8");
  assert.match(price, /return Math\.round\(n \* 100\) \/ 100;/, "development's change merged");
  assert.match(
    price,
    /\/\/ price helpers \(VAT inclusive\)/,
    "development's side of the line both changed",
  );
  assert.deepEqual(
    r.spots.map((s) => s.file),
    ["app/src/functions/price.ts"],
  );
  const spot = r.spots.find((s) => s.file === "app/src/functions/price.ts");
  assert.deepEqual(
    [spot.ours, spot.theirs],
    ["// price helpers (functions)\n", "// price helpers (VAT inclusive)\n"],
  );
  assert.equal(
    readFileSync(join(h.repo, "app/src/functions/vat.ts"), "utf8"),
    'import { rate } from "./rate";\nexport const vat = rate / 10;\n',
  );
  assert.equal(
    readFileSync(join(h.repo, "app/src/functions/__tests__/vat.test.ts"), "utf8"),
    'import { vat } from "../vat";\nexport const v = vat;\n',
    "the new test sits in __tests__ and its import is re-pointed",
  );
  assert.equal(
    existsSync(join(h.repo, "app/src/functions/old.ts")),
    false,
    "development's deletion followed",
  );
  assert.equal(
    readFileSync(join(h.repo, "app/README.md"), "utf8"),
    "Prices: app/src/functions/price.ts.\nVAT: app/src/functions/rate.ts.\n",
    "development's line joins the restructure's; the rewriter re-points the path on it",
  );
  assert.deepEqual(r.summary.written, 5);
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "transplant");
  const again = transplant({
    repoRoot: h.repo,
    onto: git(h.repo, "rev-parse", "HEAD"),
    from: h.base,
    to: h.to,
    mapRef: h.onto,
  });
  assert.equal(again.summary.written, 0);
  assert.equal(git(h.repo, "status", "--porcelain"), "");
});

test("a file the restructure deleted is listed, not carried; a dirty tree or the wrong commit is refused", () => {
  const h = history();
  write(h.repo, { "app/src/functions/rate.ts": null });
  git(h.repo, "commit", "-q", "-m", "drop rate");
  const head = git(h.repo, "rev-parse", "HEAD");
  assert.throws(
    () => transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to: h.to }),
    /not at --onto/,
  );
  writeFileSync(join(h.repo, "app/src/main.ts"), "dirty\n");
  assert.throws(
    () => transplant({ repoRoot: h.repo, onto: head, from: h.base, to: h.to }),
    /has changes/,
  );
  git(h.repo, "checkout", "-q", "--", "app/src/main.ts");
  const devRate = "export const rate = 3;\n";
  git(h.repo, "checkout", "-q", "dev");
  write(h.repo, { "app/src/lib/rate.ts": devRate });
  git(h.repo, "commit", "-q", "-m", "rate 3");
  const to = git(h.repo, "rev-parse", "HEAD");
  git(h.repo, "checkout", "-q", head);
  const r = transplant({ repoRoot: h.repo, onto: head, from: h.base, to });
  const spot = r.spots.find((s) => s.path === "app/src/lib/rate.ts");
  assert.equal(spot.kind, "delete/modify");
  assert.equal(spot.theirs, devRate);
  assert.equal(existsSync(join(h.repo, "app/src/functions/rate.ts")), false);
});

test("JSON merges key by key: one-sided changes, development wins a key both changed, a removed key it changed returns", () => {
  const base = { scripts: { a: "1", b: "2", old: "x" }, version: 1 };
  const ours = { scripts: { tool: "t", a: "1", b: "2-ours" }, version: 2 };
  const theirs = { scripts: { a: "1-dev", b: "2-dev", old: "y" }, version: 1, extra: true };
  const r = mergeJson(ours, base, theirs);
  assert.deepEqual(r.value, {
    scripts: { tool: "t", a: "1-dev", b: "2-dev", old: "y" },
    version: 2,
    extra: true,
  });
  assert.deepEqual(
    r.spots.map((s) => s.key),
    ["scripts.b", "scripts.old"],
  );
  assert.deepEqual(
    mergeJson(r.value, base, theirs).value,
    r.value,
    "merging again changes nothing",
  );
  assert.ok(REGENERATED.some((re) => re.test("pnpm-lock.yaml")));
});

test("same-name fallback helpers", () => {
  assert.equal(stem("a/b/audit-publish.function.ts"), "audit-publish");
  assert.equal(unitOf("services/studio/studio/src/x.ts"), "services/studio/studio");
  assert.equal(lineShare(Buffer.from("a\nb\n"), Buffer.from("b\nc\n")), 0.5);
  assert.equal(lineShare(null, Buffer.from("x")), 0);
});
