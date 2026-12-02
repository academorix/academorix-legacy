// Academorix file contract:
// Purpose: proves `structure replay --record`: conflict blocks are read in both marker styles, a recorded edit resolves the block whose ours side it names or replaces exact text, a block can keep its own side, recorded results by content hash and deletions apply, resolve rules take one side, a second run changes nothing, an edit that no longer fits is reported, and the committed m1 record is well formed.
// Boundary: builds throwaway folders and git repositories under the OS temp directory; never touches the real repository.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import {
  M1_RECORD,
  applyRecord,
  applyTextEdit,
  checkRecordPath,
  conflictCount,
  conflictParts,
  editKind,
  recordSteps,
  resolveBlocks,
  stepEdits,
} from "../../src/core/structure/functions/replay-record.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../../../../..");
const root = mkdtempSync(join(tmpdir(), "replay-record-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

/** A git repository with the given files committed. */
function repo(files) {
  const dir = join(root, `r${(n += 1)}`);
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), t);
  }
  git(dir, "init", "-q");
  git(dir, "config", "user.name", "replay test");
  git(dir, "config", "user.email", "replay-test@example.invalid");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  return dir;
}

const MERGE_TREE = "a\n<<<<<<< 1234\nours 1\n=======\ntheirs 1\n>>>>>>> 5678\nb\n";
const DIFF3 =
  "a\n<<<<<<< ours\nours 2\n||||||| base\nbase 2\n=======\ntheirs 2\n>>>>>>> theirs\nb\n";

test("conflict blocks: merge-tree and diff3 markers, sides and the plain text around them", () => {
  const p = conflictParts(MERGE_TREE);
  assert.deepEqual(
    p.map((x) => x.kind),
    ["text", "block", "text"],
  );
  assert.equal(p[1].ours, "ours 1\n");
  assert.equal(p[1].base, null);
  assert.equal(p[1].theirs, "theirs 1\n");
  const q = conflictParts(DIFF3).find((x) => x.kind === "block");
  assert.deepEqual([q.ours, q.base, q.theirs], ["ours 2\n", "base 2\n", "theirs 2\n"]);
  assert.equal(conflictCount(MERGE_TREE + DIFF3), 2);
  assert.equal(
    conflictParts("<<<<<<< open\nno end\n").length,
    1,
    "an unclosed marker is plain text",
  );
});

test("a text edit resolves the block whose ours side it names, else replaces exact text", () => {
  const block = applyTextEdit(MERGE_TREE, { file: "f", from: "ours 1\n", to: "both\n" });
  assert.deepEqual([block.state, block.block, block.text], ["applied", true, "a\nboth\nb\n"]);
  const plain = applyTextEdit("x old y old\n", { file: "f", from: "old", to: "new" });
  assert.equal(plain.text, "x new y new\n");
  assert.equal(applyTextEdit(plain.text, { file: "f", from: "old", to: "new" }).state, "already");
  assert.equal(applyTextEdit("x\n", { file: "f", from: "old", to: "new" }).state, "missed");
  assert.throws(
    () => applyTextEdit("ab\n", { file: "f", from: "a", to: "aa" }),
    /would apply twice/,
  );
  assert.equal(
    applyTextEdit("aa\n", { file: "f", from: "a", to: "aa", unless: "aa" }).state,
    "already",
  );
  assert.equal(
    applyTextEdit("drop me\nkeep\n", { file: "f", from: "drop me\n", to: "" }).text,
    "keep\n",
  );
  assert.equal(applyTextEdit("keep\n", { file: "f", from: "drop me\n", to: "" }).state, "already");
});

test("a block kept on its own side: from equals to resolves the block, then reads as made", () => {
  const r = applyTextEdit(MERGE_TREE, { file: "f", from: "ours 1\n", to: "ours 1\n" });
  assert.equal(r.text, "a\nours 1\nb\n");
  assert.equal(
    applyTextEdit(r.text, { file: "f", from: "ours 1\n", to: "ours 1\n" }).state,
    "already",
  );
  assert.equal(
    applyTextEdit("a\n", { file: "f", from: "ours 1\n", to: "ours 1\n" }).state,
    "missed",
  );
});

test("resolve rules take one side of every block", () => {
  assert.deepEqual(resolveBlocks(MERGE_TREE + DIFF3, "ours"), {
    text: "a\nours 1\nb\na\nours 2\nb\n",
    blocks: 2,
  });
  assert.equal(resolveBlocks(DIFF3, "theirs").text, "a\ntheirs 2\nb\n");
  assert.throws(() => resolveBlocks(DIFF3, "base"), /ours" or "theirs/);
});

test("record paths, kinds and steps", () => {
  assert.throws(() => checkRecordPath("../x"), /inside the repository/);
  assert.throws(() => checkRecordPath("/etc/x"), /inside the repository/);
  assert.equal(checkRecordPath("a/b.ts"), "a/b.ts");
  assert.equal(editKind({ file: "a", delete: true }), "delete");
  assert.equal(editKind({ file: "a", blob: "0".repeat(40) }), "blob");
  assert.equal(editKind({ file: "a", from: "x", to: "y" }), "text");
  assert.throws(() => editKind({ file: "a" }), /neither/);
  const record = {
    areas: [
      {
        area: "x",
        fixups: [
          { file: "a", from: "1", to: "2", at: "merge" },
          { file: "a", from: "3", to: "4" },
        ],
        resolve: [{ at: "merge", under: "/gen/", take: "ours" }],
      },
    ],
  };
  assert.deepEqual(recordSteps(record, "x"), ["merge", "after"]);
  assert.equal(stepEdits(record, "x", "merge").fixups.length, 1);
  assert.equal(stepEdits(record, "x", "merge").resolve.length, 1);
  assert.equal(stepEdits(record, "x").fixups[0].from, "3");
  assert.throws(() => stepEdits(record, "y"), /no area "y"/);
});

test("applyRecord: text, block, deletion, blob and resolve rule; a second run changes nothing", () => {
  const dir = repo({
    "src/a.ts": 'import { b } from "./old";\n',
    "src/gen/client.ts": MERGE_TREE,
    "src/merge.ts": DIFF3,
    "src/gone.ts": "x\n",
    "notes.md": "kept\n",
  });
  const blob = git(dir, "rev-parse", "HEAD:notes.md").trim();
  const record = {
    areas: [
      {
        area: "demo",
        fixups: [
          { at: "merge", file: "src/merge.ts", from: "ours 2\n", to: "resolved\n" },
          { file: "src/a.ts", from: '"./old"', to: '"./new"' },
          { file: "src/gone.ts", delete: true },
          { file: "docs/copy.md", blob },
        ],
        resolve: [{ at: "merge", under: "/gen/", take: "theirs" }],
      },
    ],
  };
  const merge = applyRecord({ repoRoot: dir, record, area: "demo", step: "merge" });
  assert.equal(merge.blocks, 2);
  assert.equal(readFileSync(join(dir, "src/merge.ts"), "utf8"), "a\nresolved\nb\n");
  assert.equal(readFileSync(join(dir, "src/gen/client.ts"), "utf8"), "a\ntheirs 1\nb\n");
  const dry = applyRecord({ repoRoot: dir, record, area: "demo", dryRun: true });
  assert.equal(dry.applied.length, 3);
  assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), 'import { b } from "./old";\n');
  const first = applyRecord({ repoRoot: dir, record, area: "demo" });
  assert.deepEqual([first.applied.length, first.missed.length], [3, 0]);
  assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), 'import { b } from "./new";\n');
  assert.equal(existsSync(join(dir, "src/gone.ts")), false);
  assert.equal(readFileSync(join(dir, "docs/copy.md"), "utf8"), "kept\n");
  for (const step of ["merge", "after"]) {
    const again = applyRecord({ repoRoot: dir, record, area: "demo", step });
    assert.deepEqual([again.applied, again.missed, again.written], [[], [], []], step);
  }
});

test("applyRecord reports an edit that no longer fits and a missing file", () => {
  const dir = repo({ "a.ts": "nothing here\n" });
  const record = {
    areas: [
      {
        area: "demo",
        fixups: [
          { file: "a.ts", from: "old", to: "new" },
          { file: "b.ts", from: "old", to: "new" },
        ],
      },
    ],
  };
  const r = applyRecord({ repoRoot: dir, record, area: "demo" });
  assert.deepEqual(r.missed, ["a.ts: old", "b.ts: file missing"]);
});

test("the m1 record is well formed: kinds, paths, steps, and no edit that would apply twice", () => {
  const record = JSON.parse(readFileSync(join(repoRoot, M1_RECORD), "utf8"));
  assert.deepEqual(
    record.areas.map((a) => a.area),
    ["cli", "services", "packages", "apps", "docs"],
  );
  for (const a of record.areas) {
    for (const fx of a.fixups ?? []) {
      checkRecordPath(fx.file);
      const kind = editKind(fx);
      if (kind === "text" && fx.to !== fx.from)
        assert.ok(!fx.to.includes(fx.from) || fx.unless, `${a.area} ${fx.file}`);
    }
    for (const r of a.resolve ?? []) assert.ok(["ours", "theirs"].includes(r.take));
    assert.ok(recordSteps(record, a.area).length >= 1);
  }
  // the CTO ruling (b): the apps tool sets the maplibre-mlt path itself once the apps are installed
  const apps = record.areas.find((a) => a.area === "apps").fixups;
  assert.equal(apps.filter((f) => f.file.endsWith("maplibre-mlt.test.mjs")).length, 0);
});
