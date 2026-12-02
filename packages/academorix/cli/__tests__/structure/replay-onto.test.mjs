// Academorix file contract:
// Purpose: proves `structure replay --onto`: a development range is carried onto a restructured tree through the move map (renamed files merged three-way at their new place, new files placed where their folder's files went, tests by the tests' vote, deletions followed, copies of one file paired by their paths, a same-named copy never paired with another service's (ACA-2958 C2)), development's side wins where both changed a line and the spot is listed, the rewriter re-points what the carried lines name (specifiers, the climb to the root and paths joined to it, file and folder URLs, registry strings, repo paths of moved files and folders, in shell, regex and part-joined forms), a key the restructure deleted stays deleted, every carried file holds development's lines, a stale path and a removed line left in an extracted file are listed until the record resolves them, the committed m1 transplant record is well formed, a file the restructure deleted is listed, a second run writes nothing, a gitleaks fingerprint pinned to a commit survives a replay byte for byte, a versioned legal record folder is carried as development's bytes and never re-pointed, and the transplant refuses a dirty tree or the wrong commit.
// Boundary: builds throwaway git repositories under the OS temp directory; never touches the real repository.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  M1_TRANSPLANT_RECORD,
  REGENERATED,
  TRANSPLANT_AREA,
  developmentLines,
  folderPlace,
  isTest,
  keepUnits,
  lineShare,
  linePaths,
  mergeJson,
  mergeTheirsWins,
  moveMap,
  parseNameStatus,
  pathLikeness,
  pathPlacer,
  pathToken,
  repairDuplicates,
  rewritePathTokens,
  selfClimbRefs,
  stem,
  transplant,
  unitOf,
  verbatimPaths,
} from "../../src/core/structure/functions/replay-onto.function.mjs";
import {
  checkRecordPath,
  editKind,
} from "../../src/core/structure/functions/replay-record.function.mjs";
import {
  fingerprintSpans,
  isPinnedFingerprint,
} from "../../src/core/structure/functions/gitleaks-fingerprint.function.mjs";
import { isLegalRecordPath } from "../../src/core/structure/functions/legal-record.function.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");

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

test("JSON merges key by key: one-sided changes, development wins a key both changed, a key the restructure deleted stays deleted", () => {
  const base = { scripts: { a: "1", b: "2", old: "x" }, version: 1 };
  const ours = { scripts: { tool: "t", a: "1", b: "2-ours" }, version: 2 };
  const theirs = { scripts: { a: "1-dev", b: "2-dev", old: "y" }, version: 1, extra: true };
  const r = mergeJson(ours, base, theirs);
  assert.deepEqual(r.value, {
    scripts: { tool: "t", a: "1-dev", b: "2-dev" },
    version: 2,
    extra: true,
  });
  assert.deepEqual(
    r.spots.map((s) => s.key),
    ["scripts.b", "scripts.old"],
  );
  const gone = r.spots.find((s) => s.key === "scripts.old");
  assert.equal(gone.theirs, "y", "development's value of the deleted key is in the report");
  assert.match(gone.note, /deletion stands/);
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

test("folder places: a folder's own files vote first, then every file below it; a split folder has none", () => {
  const where = new Map([
    ["app/package.json", "apps/x/app/package.json"],
    ["app/tsconfig.json", "apps/x/app/tsconfig.json"],
    ["app/eas.json", "apps/x/app/eas.json"],
    ["app/main.ts", "apps/x/app/src/main.ts"],
    ["app/lib/a.ts", "apps/x/app/src/lib/a.ts"],
    ["app/lib/b.ts", "apps/x/app/src/lib/b.ts"],
    ["web/locales/en.json", "web/assets/lang/en.json"],
    ["web/locales/ar.json", "web/assets/lang/ar.json"],
    ["split/a.ts", "one/a.ts"],
    ["split/b.ts", "two/b.ts"],
  ]);
  const placed = (f) => where.get(f) ?? null;
  const files = (d) => [...where.keys()].filter((f) => f.startsWith(`${d}/`));
  assert.equal(
    folderPlace("app", files("app"), placed),
    "apps/x/app",
    "package.json says where the app went",
  );
  assert.equal(folderPlace("app/lib", files("app/lib"), placed), "apps/x/app/src/lib");
  assert.equal(folderPlace("web/locales", files("web/locales"), placed), "web/assets/lang");
  assert.equal(folderPlace("split", files("split"), placed), null);
  const place = pathPlacer({
    moves: new Map([["app/main.ts", "apps/x/app/src/main.ts"]]),
    oldFiles: new Set([...where.keys(), "keep/x.ts", "old/gone.ts"]),
    oldDirs: new Set(["app", "app/lib", "web", "web/locales", "split", "keep", "old"]),
    finalFiles: new Set([...where.values(), "keep/x.ts", "new/gone.function.ts"]),
    finalDirs: new Set([
      "apps",
      "apps/x",
      "apps/x/app",
      "web",
      "web/assets",
      "web/assets/lang",
      "keep",
      "new",
    ]),
    fallback: (p) => (p === "old/gone.ts" ? "new/gone.function.ts" : null),
    folder: (d) => folderPlace(d, files(d), placed),
  });
  assert.equal(place("app/main.ts"), "apps/x/app/src/main.ts", "a moved file");
  assert.equal(place("old/gone.ts"), "new/gone.function.ts", "the same-name fallback");
  assert.equal(place("web/locales/"), "web/assets/lang/", "a moved folder keeps its slash");
  assert.equal(place("web/locales/en"), "web/assets/lang/en", "a path below a moved folder");
  assert.equal(place("keep/x.ts"), null, "a file that stayed");
  assert.equal(place("web/other"), null, "a folder that is still there");
  assert.equal(place("app"), null, "one part is never read as a moved folder");
  assert.equal(place("split/a"), null, "not a folder of the old layout");
});

/** An old `getOrm` file and its restructured copy: alike enough for git's rename detection, but not byte-identical. */
const OLD_ORM =
  'import { db } from "./database";\nexport const getOrm = () => db;\nexport const one = 1;\nexport const two = 2;\n';
const NEW_ORM =
  'import { db } from "../infra/database";\nexport const getOrm = () => db;\nexport const one = 1;\nexport const two = 2;\n';

/**
 * ACA-2958 C2 plant: two services hold the same `orm.ts`; the restructure moves `alpha` to `zeta` and `beta` to
 * `beta`, changing every copy alike. Git pairs `old/alpha/orm.ts` with beta's new orm (the destinations sort the
 * other way round from their sources). Development adds `old/alpha/c.ts`, which imports alpha's own `./orm`.
 */
function crossHistory() {
  const repo = join(root, `r${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay-test@example.invalid");
  const old = {};
  for (const s of ["alpha", "beta"]) {
    old[`services/old/${s}/orm.ts`] = OLD_ORM;
    old[`services/old/${s}/a.ts`] = `export const ${s}A = "${s} a";\n`;
    old[`services/old/${s}/b.ts`] = `export const ${s}B = "${s} b";\n`;
  }
  write(repo, old);
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  write(repo, {
    "services/old/alpha/c.ts": 'import { getOrm } from "./orm";\nexport const alphaC = getOrm;\n',
  });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "restructured", base);
  git(repo, "rm", "-rq", "services/old");
  const moved = {};
  for (const [s, unit] of [
    ["alpha", "services/new/zeta"],
    ["beta", "services/new/beta"],
  ]) {
    moved[`${unit}/src/database/orm.ts`] = NEW_ORM;
    moved[`${unit}/src/functions/a.ts`] = `export const ${s}A = "${s} a";\n`;
    moved[`${unit}/src/functions/b.ts`] = `export const ${s}B = "${s} b";\n`;
  }
  write(repo, moved);
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  return { repo, base, to, onto };
}

test("a same-named file is never paired with another service's copy (ACA-2958 C2): planted crosswise pair re-paired", () => {
  // the planted map: the WB transplant's real pairs (workforce's orm went to calendar-sync's, calendar-sync's to
  // marketing's), plus a real move to another unit (no file of its name where its unit went) that must stay
  const renamed = new Map([
    ["services/academy/workforce/orm.ts", "services/academorix/calendar-sync/src/database/orm.ts"],
    [
      "services/academy/workforce/api-plan.ts",
      "services/workforce/workforce/src/functions/api-plan.ts",
    ],
    [
      "services/academy/workforce/api-status.ts",
      "services/workforce/workforce/src/functions/api-status.ts",
    ],
    ["services/academy/calendar-sync/orm.ts", "services/academorix/marketing/src/database/orm.ts"],
    [
      "services/academy/calendar-sync/sync.ts",
      "services/academorix/calendar-sync/src/functions/sync.ts",
    ],
    [
      "services/academy/calendar-sync/feed.ts",
      "services/academorix/calendar-sync/src/functions/feed.ts",
    ],
    ["services/comms/marketing/orm.ts", "services/workforce/workforce/src/database/orm.ts"],
    ["services/comms/marketing/site.ts", "services/academorix/marketing/src/functions/site.ts"],
    ["services/comms/marketing/leads.ts", "services/academorix/marketing/src/functions/leads.ts"],
    ["services/comms/marketing/forms.ts", "services/academorix/marketing/src/functions/forms.ts"],
    ["services/comms/marketing/pages.ts", "services/academorix/marketing/src/functions/pages.ts"],
    ["services/comms/marketing/moved.ts", "services/platform/tenancy/src/functions/moved.ts"],
    ["services/comms/marketing/notes.json", "services/platform/tenancy/src/notes.json"],
  ]);
  const ontoFiles = new Set([...renamed.values(), "services/academorix/marketing/src/notes.ts"]);
  const kept = keepUnits(renamed, ontoFiles);
  assert.equal(
    kept.get("services/academy/workforce/orm.ts"),
    "services/workforce/workforce/src/database/orm.ts",
  );
  assert.equal(
    kept.get("services/academy/calendar-sync/orm.ts"),
    "services/academorix/calendar-sync/src/database/orm.ts",
  );
  assert.equal(
    kept.get("services/comms/marketing/orm.ts"),
    "services/academorix/marketing/src/database/orm.ts",
  );
  assert.equal(
    kept.get("services/comms/marketing/moved.ts"),
    "services/platform/tenancy/src/functions/moved.ts",
    "a real move to another unit stays",
  );
  assert.equal(
    kept.get("services/comms/marketing/notes.json"),
    "services/platform/tenancy/src/notes.json",
    "a file of the same name but another extension is not a copy",
  );
  assert.deepEqual(
    [...kept].filter(([from]) => !from.endsWith("/orm.ts")),
    [...renamed].filter(([from]) => !from.endsWith("/orm.ts")),
    "every other rename is untouched",
  );

  // the same through git: the plant's precondition is that git really pairs the copies crosswise
  const h = crossHistory();
  const raw = parseNameStatus(
    git(h.repo, "diff", "-M", "-l0", "--name-status", "-z", "--diff-filter=R", h.base, h.onto),
  ).filter((e) => e.status === "R");
  assert.equal(
    raw.find((e) => e.from === "services/old/alpha/orm.ts")?.to,
    "services/new/beta/src/database/orm.ts",
    "plant precondition: git pairs alpha's orm with beta's",
  );
  const map = moveMap(h.repo, h.base, h.onto);
  assert.equal(
    map.renamed.get("services/old/alpha/orm.ts"),
    "services/new/zeta/src/database/orm.ts",
  );
  assert.equal(
    map.renamed.get("services/old/beta/orm.ts"),
    "services/new/beta/src/database/orm.ts",
  );

  // and the transplant re-points development's `./orm` to alpha's own orm, never beta's
  const r = transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to: h.to });
  assert.deepEqual(r.missing, []);
  assert.equal(
    readFileSync(join(h.repo, "services/new/zeta/src/functions/c.ts"), "utf8"),
    'import { getOrm } from "../database/orm";\nexport const alphaC = getOrm;\n',
  );
});

test("copies of one file are paired with the new place most like their own path", () => {
  const renames = [
    { from: "apps/mobile/assets/cast/a.webp", to: "apps/x/landing/public/cast/a.webp" },
    { from: "apps/web/public/cast/a.webp", to: "apps/x/mobile/src/assets/cast/a.webp" },
    { from: "apps/console/public/cast/a.webp", to: "apps/x/console/public/cast/a.webp" },
    { from: "lib/one.ts", to: "src/one.ts" },
  ];
  const fromIds = new Map([
    ["apps/mobile/assets/cast/a.webp", "c1"],
    ["apps/web/public/cast/a.webp", "c1"],
    ["apps/console/public/cast/a.webp", "c1"],
    ["lib/one.ts", "o1"],
  ]);
  const ontoIds = new Map(renames.map((e) => [e.to, fromIds.get(e.from)]));
  const r = repairDuplicates(renames, fromIds, ontoIds);
  assert.equal(r.get("apps/mobile/assets/cast/a.webp"), "apps/x/mobile/src/assets/cast/a.webp");
  assert.equal(r.get("apps/web/public/cast/a.webp"), "apps/x/landing/public/cast/a.webp");
  assert.equal(r.get("apps/console/public/cast/a.webp"), "apps/x/console/public/cast/a.webp");
  assert.equal(r.get("lib/one.ts"), "src/one.ts");
  assert.ok(pathLikeness("a/b/c.ts", "x/b/c.ts") > pathLikeness("a/b/c.ts", "x/y/c.ts"));
});

test("path forms: a shell variable or interpolation before a path, an escaped regex path, a path in parts", () => {
  const moves = new Map([
    ["apps/mobile/eas.json", "apps/x/mobile/eas.json"],
    ["docs/run.md", "apps/docs/run.md"],
  ]);
  const place = (p) => moves.get(p) ?? (p === "apps/mobile" ? "apps/x/mobile" : null);
  const line = [
    'dir="$export_dir/apps/mobile"',
    "pwd=${SHA}-prod/apps/mobile",
    "/no build profile in apps\\/mobile\\/eas\\.json; see docs\\/run\\.md/",
    'mkdirSync(join(hub, "apps", "mobile"));',
  ].join(" ");
  const r = rewritePathTokens(line, new Set([line]), moves, place);
  assert.equal(
    r.text,
    [
      'dir="$export_dir/apps/x/mobile"',
      "pwd=${SHA}-prod/apps/x/mobile",
      "/no build profile in apps\\/x\\/mobile\\/eas\\.json; see apps\\/docs\\/run\\.md/",
      'mkdirSync(join(hub, "apps", "x", "mobile"));',
    ].join(" "),
  );
  assert.deepEqual(pathToken("x/apps/mobile", 1, "$x/apps/mobile"), {
    lead: "x/",
    bare: "apps/mobile",
    tail: "",
  });
  assert.deepEqual(linePaths('join(hub, "apps", "mobile") apps\\/mobile docs/run.md.'), [
    "apps/mobile",
    "apps/mobile",
    "docs/run.md",
  ]);
});

test("climbs from the module's own folder, in the forms the apps finder does not read", () => {
  const text = [
    "const here = dirname(fileURLToPath(import.meta.url));",
    'const a = join(here, "..", "..");',
    'const b = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");',
    'const c = join(here, `${x}`, "y");',
  ].join("\n");
  const refs = selfClimbRefs(text);
  assert.deepEqual(
    refs.map((r) => r.spec),
    ["../..", "../.."],
  );
  assert.equal(refs[0].render("../../.."), ', "..", "..", ".."');
});

/**
 * A history whose restructure moves files to deeper folders: the tools into cli/src/core/scripts (the checks into
 * cli/src/core/check/functions), the app's code into src/ and its locales to assets/lang, a service's secret
 * declarations into src/infra, the docs into docs/src, a root script deleted; development adds a module that climbs to
 * the root, joins paths to it and names folders by URL, a registry row, a fixture, a doc line, removes a secret and
 * changes the deleted root script.
 */
const GUIDE =
  "# Guide\n\nThe app keeps its strings in one place.\nEach language is one file of keys.\n";
const ROW_A = '  { id: "a", module: "./checks/a.mjs" },';
const CHECKS = (rows) =>
  [
    "// the repository checks",
    "// each row names a module or a command",
    "export const CHECKS = [",
    ...rows,
    "];",
    "",
  ].join("\n");

function deepHistory() {
  const repo = join(root, `d${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay-test@example.invalid");
  const pkg = (scripts) => `${JSON.stringify({ name: "r", scripts }, null, 2)}\n`;
  write(repo, {
    "tools/scripts/repo-check.mjs": CHECKS([ROW_A]),
    "tools/scripts/checks/a.mjs": "export const a = 1;\n",
    "tools/scripts/report.mjs": "export const report = 1;\n",
    "tools/scripts/util.mjs": "export const util = 1;\n",
    "app/package.json": '{ "name": "app" }\n',
    "app/main.ts": "export const m = 1;\n",
    "app/locales/en.json": '{ "hi": "Hi" }\n',
    "app/locales/ar.json": '{ "hi": "Marhaba" }\n',
    "lib/x.ts": "export const x = 1;\n",
    "lib/y.ts": "export const y = 2;\n",
    "svc/a/b/cfg.ts": "export const secret = (n: string) => n;\n",
    "svc/a/b/secrets.ts": [
      'import { secret } from "./cfg";',
      'const keep = secret("Keep");',
      'const oldOne = secret("OldOne");',
      "export const k = keep;",
      "export const o = oldOne;",
      "",
    ].join("\n"),
    "docs/guide.md": `${GUIDE}Strings: app/locales.\n`,
    "package.json": pkg({ test: "x", "old:test": "node --test tools/scripts/*.test.mjs" }),
  });
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  write(repo, {
    "tools/scripts/report2.mjs": [
      'import { dirname, join } from "node:path";',
      'import path from "node:path";',
      'import { fileURLToPath } from "node:url";',
      "const here = dirname(fileURLToPath(import.meta.url));",
      'export const root = join(here, "..", "..");',
      'export const en = join(root, "app", "locales", "en.json");',
      'export const strings = new URL("../../app/locales/", import.meta.url);',
      'export const pkg = new URL("../../app/package.json", import.meta.url);',
      'export const top = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");',
      "",
    ].join("\n"),
    "tools/scripts/repo-check.mjs": CHECKS([ROW_A, '  { id: "b", module: "./checks/b.mjs" },']),
    "tools/scripts/checks/b.mjs": "export const b = 2;\n",
    "tools/scripts/fixture.mjs": 'export const files = { "app/main.ts": "export const m = 2;" };\n',
    "svc/a/b/secrets.ts": [
      'import { secret } from "./cfg";',
      'const keep = secret("Keep");',
      "export const k = keep;",
      "",
    ].join("\n"),
    "docs/guide.md": `${GUIDE}Strings: app/locales.\nArabic: app/locales/ar.json and $dir/app/locales.\n`,
    "package.json": pkg({
      test: "x",
      "old:test": "node --test tools/scripts/*.test.mjs tools/scripts/report2.test.mjs",
    }),
  });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "restructured", base);
  const mv = (a, b) => {
    mkdirSync(dirname(join(repo, b)), { recursive: true });
    git(repo, "mv", a, b);
  };
  mv("tools/scripts/repo-check.mjs", "cli/src/core/scripts/check/repo-check.script.mjs");
  mv("tools/scripts/checks/a.mjs", "cli/src/core/check/functions/a.mjs");
  mv("tools/scripts/report.mjs", "cli/src/core/scripts/report.mjs");
  mv("tools/scripts/util.mjs", "cli/src/core/scripts/util.mjs");
  mv("app/main.ts", "app/src/main.ts");
  mv("app/locales/en.json", "app/assets/lang/en.json");
  mv("app/locales/ar.json", "app/assets/lang/ar.json");
  mv("lib/x.ts", "one/x.ts");
  mv("lib/y.ts", "two/y.ts");
  mv("docs/guide.md", "docs/src/guide.md");
  write(repo, {
    "cli/src/core/scripts/check/repo-check.script.mjs": CHECKS([
      '  { id: "a", module: "../../check/functions/a.mjs" },',
    ]),
    "svc/a/b/src/infra/secrets.ts": [
      'import { secret } from "../../cfg";',
      'export const keep = secret("Keep");',
      'export const oldOne = secret("OldOne");',
      "",
    ].join("\n"),
    "svc/a/b/secrets.ts": [
      'import { keep, oldOne } from "./src/infra/secrets";',
      "export const k = keep;",
      "export const o = oldOne;",
      "",
    ].join("\n"),
    "docs/src/guide.md": `${GUIDE}Strings: app/assets/lang.\n`,
    "package.json": pkg({ test: "x" }),
  });
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  return { repo, base, to, onto };
}

test("transplant at a new depth: climbs, joined, URL, registry and folder paths re-pointed; deleted key, leftover and stale listed", () => {
  const h = deepHistory();
  const r = transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to: h.to });
  const read = (p) => readFileSync(join(h.repo, p), "utf8");
  const report2 = read("cli/src/core/scripts/report2.mjs");
  assert.match(report2, /export const root = join\(here, "\.\.", "\.\.", "\.\.", "\.\."\);/);
  assert.match(report2, /join\(root, "app", "assets", "lang", "en\.json"\)/);
  assert.match(
    report2,
    /new URL\("\.\.\/\.\.\/\.\.\/\.\.\/app\/assets\/lang\/", import\.meta\.url\)/,
  );
  assert.match(
    report2,
    /new URL\("\.\.\/\.\.\/\.\.\/\.\.\/app\/package\.json", import\.meta\.url\)/,
  );
  assert.match(report2, /fileURLToPath\(import\.meta\.url\)\), "\.\.\/\.\.\/\.\.\/\.\."\);/);
  assert.match(
    read("cli/src/core/scripts/check/repo-check.script.mjs"),
    /module: "\.\.\/\.\.\/check\/functions\/b\.mjs"/,
    "the registry row names the check where its folder went",
  );
  assert.ok(existsSync(join(h.repo, "cli/src/core/check/functions/b.mjs")));
  assert.equal(
    read("docs/src/guide.md"),
    `${GUIDE}Strings: app/assets/lang.\nArabic: app/assets/lang/ar.json and $dir/app/assets/lang.\n`,
  );
  assert.match(read("cli/src/core/scripts/fixture.mjs"), /"app\/src\/main\.ts"/);
  assert.equal(JSON.parse(read("package.json")).scripts["old:test"], undefined);
  assert.ok(r.spots.some((s) => s.key === "scripts.old:test" && /deletion stands/.test(s.note)));
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(
    r.leftovers.map((l) => [l.file, l.text]),
    [["svc/a/b/src/infra/secrets.ts", 'export const oldOne = secret("OldOne");']],
    "the declaration development removed is still where the restructure moved it",
  );
});

test("transplant with a record: fixture paths kept verbatim, edits on both sides, the leftover removed, a stale path listed then fixed; a second run writes nothing", () => {
  const h = deepHistory();
  // development names the split lib/ folder: no folder place, so the path is stale until the record re-points it
  git(h.repo, "checkout", "-q", h.to);
  write(h.repo, {
    "tools/scripts/libs.mjs": 'export const lib = new URL("../../lib/", import.meta.url);\n',
  });
  git(h.repo, "commit", "-q", "-m", "development names lib/");
  const to = git(h.repo, "rev-parse", "HEAD");
  git(h.repo, "checkout", "-q", h.onto);
  const bare = transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to });
  assert.deepEqual(
    bare.stale.map((s) => [s.file, s.spec]),
    [["cli/src/core/scripts/libs.mjs", "../../lib/"]],
  );
  git(h.repo, "checkout", "-q", "--", ".");
  git(h.repo, "clean", "-q", "-fd");
  const record = {
    areas: [
      {
        area: TRANSPLANT_AREA,
        verbatimPaths: [{ file: "cli/src/core/scripts/fixture.mjs", why: "a fixture" }],
        fixups: [
          {
            file: "cli/src/core/scripts/libs.mjs",
            from: 'new URL("../../lib/", import.meta.url)',
            to: 'new URL("../../../../one/", import.meta.url)',
            why: "lib/ was split; x.ts went to one/",
          },
          {
            file: "svc/a/b/src/infra/secrets.ts",
            from: 'export const oldOne = secret("OldOne");\n',
            to: "",
            why: "the declaration development removed",
          },
          {
            file: "svc/a/b/secrets.ts",
            from: "import { keep, oldOne } from",
            to: "import { keep } from",
            why: "its import",
          },
        ],
      },
    ],
  };
  const r = transplant({ repoRoot: h.repo, onto: h.onto, from: h.base, to, record });
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.leftovers, []);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.record.missed, []);
  const read = (p) => readFileSync(join(h.repo, p), "utf8");
  assert.match(
    read("cli/src/core/scripts/fixture.mjs"),
    /"app\/main\.ts"/,
    "verbatim: as development wrote it",
  );
  assert.match(read("cli/src/core/scripts/libs.mjs"), /"\.\.\/\.\.\/\.\.\/\.\.\/one\/"/);
  assert.equal(
    read("svc/a/b/secrets.ts"),
    'import { keep } from "./src/infra/secrets";\nexport const k = keep;\n',
  );
  assert.doesNotMatch(read("svc/a/b/src/infra/secrets.ts"), /OldOne/);
  git(h.repo, "add", "-A");
  git(h.repo, "commit", "-q", "-m", "transplant");
  const again = transplant({
    repoRoot: h.repo,
    onto: git(h.repo, "rev-parse", "HEAD"),
    from: h.base,
    to,
    mapRef: h.onto,
    record,
  });
  assert.equal(again.summary.written, 0);
  assert.deepEqual(
    [again.stale, again.leftovers, again.record.missed, again.record.applied],
    [[], [], [], []],
  );
  assert.equal(git(h.repo, "status", "--porcelain"), "");
  assert.throws(
    () => verbatimPaths({ areas: [{ area: TRANSPLANT_AREA, verbatimPaths: [{ file: "a/b" }] }] }),
    /says why/,
  );
});

test("the committed m1 transplant record is well formed: text edits with a reason, plain paths, verbatim files with a reason", () => {
  const record = JSON.parse(readFileSync(join(repoRoot, M1_TRANSPLANT_RECORD), "utf8"));
  assert.deepEqual(
    record.areas.map((a) => a.area),
    [TRANSPLANT_AREA],
  );
  const [area] = record.areas;
  assert.ok(area.fixups.length > 0);
  for (const fx of area.fixups) {
    checkRecordPath(fx.file);
    assert.equal(editKind(fx), "text", fx.file);
    assert.ok(typeof fx.why === "string" && fx.why.length > 20, `${fx.file} says why`);
    assert.ok(!fx.to.includes(fx.from) || fx.unless, `${fx.file}: an edit that would apply twice`);
  }
  assert.deepEqual(verbatimPaths(record), [
    "packages/academorix/cli/__tests__/gen/check-backend-closure.test.mjs",
  ]);
});

const FP_PRICE = `${"a1".repeat(20)}:app/src/lib/price.test.ts:generic-api-key:3`;
const FP_RATE = `${"b2".repeat(20)}:app/src/lib/rate.ts:generic-api-key:1`;

test("a gitleaks fingerprint pinned to a commit is never re-pointed and never read as a stale path", () => {
  const moves = new Map([
    ["app/src/lib/price.test.ts", "app/src/functions/__tests__/price.test.ts"],
  ]);
  const text = `# app/src/lib/price.test.ts\n${FP_PRICE}\n`;
  const r = rewritePathTokens(text, new Set(text.split("\n")), moves);
  assert.equal(
    r.text,
    `# app/src/functions/__tests__/price.test.ts\n${FP_PRICE}\n`,
    "the comment follows the move; the fingerprint stays byte for byte",
  );
  assert.deepEqual(linePaths(FP_PRICE), []);
  assert.equal(isPinnedFingerprint(FP_PRICE), true);
  assert.equal(
    isPinnedFingerprint("app/src/lib/price.test.ts:generic-api-key:3"),
    false,
    "a commit-less fingerprint names the scanned tree, not history",
  );
  assert.deepEqual(fingerprintSpans(`x\n${FP_PRICE}`), [
    { start: 2, end: 2 + 41 + "app/src/lib/price.test.ts".length },
  ]);
});

test("transplant: a planted .gitleaksignore fingerprint survives a replay unchanged", () => {
  const repo = join(root, `r${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay-test@example.invalid");
  const IGNORE = `# fixture in app/src/lib/price.test.ts\n${FP_PRICE}\n`;
  write(repo, {
    "app/src/lib/price.test.ts": TEST,
    "app/src/lib/price.ts": PRICE,
    "app/src/lib/rate.ts": "export const rate = 2;\n",
    ".gitleaksignore": IGNORE,
  });
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  const DEV = `${IGNORE}# fixture in app/src/lib/rate.ts\n${FP_RATE}\n`;
  write(repo, { ".gitleaksignore": DEV });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "restructured", base);
  mkdirSync(join(repo, "app/src/functions/__tests__"), { recursive: true });
  git(repo, "mv", "app/src/lib/price.ts", "app/src/functions/price.ts");
  git(repo, "mv", "app/src/lib/rate.ts", "app/src/functions/rate.ts");
  git(repo, "mv", "app/src/lib/price.test.ts", "app/src/functions/__tests__/price.test.ts");
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  const r = transplant({ repoRoot: repo, onto, from: base, to });
  const got = readFileSync(join(repo, ".gitleaksignore"), "utf8");
  const fingerprints = (t) => t.split("\n").filter((l) => isPinnedFingerprint(l));
  assert.deepEqual(
    fingerprints(got),
    [FP_PRICE, FP_RATE],
    "every fingerprint exactly as development wrote it",
  );
  assert.match(
    got,
    /^# fixture in app\/src\/functions\/rate\.ts$/m,
    "a comment line says where the file lives now",
  );
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.missing, []);
});

const LEGAL_V1 = "docs/legal/v1.0";
const NEW_LEGAL = "docs/internal/policies/legal";

test("a versioned legal record folder is recognised at any depth, and only a version folder", () => {
  assert.equal(isLegalRecordPath("docs/legal/v1.0.2/CHANGES.md"), true);
  assert.equal(
    isLegalRecordPath("apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md"),
    true,
  );
  assert.equal(isLegalRecordPath("docs/legal/v2.2/SHA256SUMS"), true);
  assert.equal(isLegalRecordPath("./docs/legal/v1.0/terms.en.md"), true);
  assert.equal(isLegalRecordPath("docs/legal/pilot-agreement.md"), false);
  assert.equal(isLegalRecordPath("docs/legal/drafts/terms.md"), false);
  assert.equal(
    isLegalRecordPath("docs/legal/v1.0"),
    false,
    "the folder itself is not a file in it",
  );
  assert.equal(isLegalRecordPath("apps/web/lib/marketing/content/legal-version.ts"), false);
  assert.equal(isLegalRecordPath(undefined), false);
});

test("transplant: a versioned legal record folder is carried as development's bytes, never re-pointed", () => {
  const repo = join(root, `r${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "replay test");
  git(repo, "config", "user.email", "replay-test@example.invalid");
  const CHANGES = `# v1.0\n\nThe text is ${LEGAL_V1}/terms.md; prices in app/src/lib/price.ts.\n`;
  write(repo, {
    "app/src/lib/price.ts": PRICE,
    "app/src/lib/rate.ts": "export const rate = 2;\n",
    [`${LEGAL_V1}/terms.md`]: "Terms, version 1.0.\n",
    [`${LEGAL_V1}/CHANGES.md`]: CHANGES,
    "docs/legal/README.md": `The record: ${LEGAL_V1}/terms.md.\n`,
  });
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  // development adds a version (naming the old paths, as its published text does) and amends the old one's history
  const V101 = `# v1.0.1\n\nSince ${LEGAL_V1}/CHANGES.md: app/src/lib/rate.ts is 2.\n`;
  const CHANGES_DEV = `${CHANGES}\nAmended: see docs/legal/v1.0.1/CHANGES.md and app/src/lib/rate.ts.\n`;
  write(repo, {
    "docs/legal/v1.0.1/CHANGES.md": V101,
    "docs/legal/v1.0.1/terms.md": "Terms, version 1.0.1.\n",
    [`${LEGAL_V1}/CHANGES.md`]: CHANGES_DEV,
  });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  // the restructure moves the record folders and the code, and (the wb1 defect) re-points a path inside the record
  git(repo, "checkout", "-q", "-b", "restructured", base);
  mkdirSync(join(repo, "docs/internal/policies"), { recursive: true });
  git(repo, "mv", "docs/legal", NEW_LEGAL);
  mkdirSync(join(repo, "app/src/functions"), { recursive: true });
  git(repo, "mv", "app/src/lib/price.ts", "app/src/functions/price.ts");
  git(repo, "mv", "app/src/lib/rate.ts", "app/src/functions/rate.ts");
  write(repo, {
    [`${NEW_LEGAL}/v1.0/CHANGES.md`]: CHANGES.replace(LEGAL_V1, `${NEW_LEGAL}/v1.0`).replace(
      "app/src/lib/price.ts",
      "app/src/functions/price.ts",
    ),
  });
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  const r = transplant({ repoRoot: repo, onto, from: base, to });
  const at = (p) => r.files.find((f) => f.path === p);
  assert.equal(at("docs/legal/v1.0.1/CHANGES.md").dest, `${NEW_LEGAL}/v1.0.1/CHANGES.md`);
  assert.equal(
    readFileSync(join(repo, NEW_LEGAL, "v1.0.1/CHANGES.md"), "utf8"),
    V101,
    "a new version's text is development's bytes: no path in it re-pointed",
  );
  assert.equal(
    readFileSync(join(repo, NEW_LEGAL, "v1.0/CHANGES.md"), "utf8"),
    CHANGES_DEV,
    "both sides changed a record file: development's bytes win whole, the restructure's re-pointing is gone",
  );
  assert.ok(
    r.spots.some((s) => s.file === `${NEW_LEGAL}/v1.0/CHANGES.md` && s.kind === "legal record"),
    "the both-changed record file is listed",
  );
  assert.equal(
    r.rewrites.some((w) => isLegalRecordPath(w.file)),
    false,
    "no rewrite lands in a record folder",
  );
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.missing, []);
});
