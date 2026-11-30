import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  mergeJson,
  mergeTexts,
  same,
  styleOf,
} from "../../src/core/scripts/merge/json-merge.script.mjs";

const SCRIPT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/merge/json-merge.script.mjs",
);
const j = (v) => `${JSON.stringify(v, null, 2)}\n`;

test("keys added on both sides merge; a sorted catalogue stays sorted", () => {
  // Both sides sorted, as the catalogues are: each added key sits in its sorted place.
  const base = { "a.one": "1", "c.three": "3", "e.five": "5" };
  const ours = { "a.one": "1", "b.two": "2", "c.three": "3", "e.five": "5" };
  const theirs = { "a.one": "1", "c.three": "3", "d.four": "4", "e.five": "5", "f.six": "6" };
  const r = mergeTexts(j(base), j(ours), j(theirs));
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(Object.keys(JSON.parse(r.text)), [
    "a.one",
    "b.two",
    "c.three",
    "d.four",
    "e.five",
    "f.six",
  ]);
});

test("one side changes, the other side keeps: the change wins; the same change on both is kept once", () => {
  const base = { x: "old", y: "same", z: "z" };
  const r = mergeJson(base, { ...base, x: "new" }, { ...base, y: "same", z: "z2" });
  assert.deepEqual(r, { value: { x: "new", y: "same", z: "z2" }, conflicts: [] });
  const both = mergeJson(base, { ...base, x: "new" }, { ...base, x: "new" });
  assert.deepEqual(both, { value: { ...base, x: "new" }, conflicts: [] });
});

test("deletions: one side deletes an untouched key; deleting a key the other changed is a conflict", () => {
  const base = { a: 1, b: 2 };
  assert.deepEqual(mergeJson(base, { a: 1 }, { a: 1, b: 2, c: 3 }), {
    value: { a: 1, c: 3 },
    conflicts: [],
  });
  const r = mergeJson(base, { a: 1 }, { a: 1, b: 9 });
  assert.deepEqual(r.conflicts, ["b"]);
  assert.deepEqual(r.value, { a: 1 }, "ours (the deletion) is kept where it conflicts");
});

test("a real conflict: both sides change one key differently; ours is kept and the path is named", () => {
  const base = { scripts: { verify: "a", lint: "l" }, dependencies: { zod: "1" } };
  const ours = { scripts: { verify: "b", lint: "l" }, dependencies: { zod: "1", pg: "8" } };
  const theirs = { scripts: { verify: "c", lint: "l2" }, dependencies: { zod: "2" } };
  const r = mergeJson(base, ours, theirs);
  assert.deepEqual(r.conflicts, ["scripts.verify"]);
  assert.deepEqual(r.value, {
    scripts: { verify: "b", lint: "l2" },
    dependencies: { zod: "2", pg: "8" },
  });
});

test("package.json: scripts and dependencies merge key by key; arrays are whole values", () => {
  const base = { name: "r", scripts: { a: "1" }, workspaces: ["apps/*"] };
  const ours = { ...base, scripts: { a: "1", b: "2" }, workspaces: ["apps/*", "tools"] };
  const theirs = { ...base, scripts: { a: "1", c: "3" } };
  const r = mergeJson(base, ours, theirs);
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.value, {
    name: "r",
    scripts: { a: "1", b: "2", c: "3" },
    workspaces: ["apps/*", "tools"],
  });
  const arrays = mergeJson(base, { ...base, workspaces: ["x"] }, { ...base, workspaces: ["y"] });
  assert.deepEqual(arrays.conflicts, ["workspaces"]);
});

test("a file new on both sides (no base) merges by key; an object against a string conflicts", () => {
  const r = mergeTexts("", j({ a: 1 }), j({ b: 2 }));
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(JSON.parse(r.text), { a: 1, b: 2 });
  assert.deepEqual(mergeJson({ a: { x: 1 } }, { a: { x: 2 } }, { a: "flat" }).conflicts, ["a"]);
});

test("the output keeps ours' indentation and final newline; equality ignores key order", () => {
  assert.deepEqual(styleOf('{\n    "a": 1\n}'), { indent: "    ", newline: false });
  assert.deepEqual(styleOf('{\n\t"a": 1\n}\n'), { indent: "\t", newline: true });
  const r = mergeTexts('{\n    "a": 1\n}', '{\n    "a": 1,\n    "b": 2\n}', '{\n    "a": 1\n}');
  assert.equal(r.text, '{\n    "a": 1,\n    "b": 2\n}');
  assert.equal(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true);
  assert.equal(same([1, 2], [2, 1]), false);
});

test("the script: exit 0 and the merged file; exit 1 with the conflicting path; exit 2 on bad JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "json-merge-"));
  try {
    const put = (name, v) => {
      writeFileSync(join(dir, name), typeof v === "string" ? v : j(v));
      return join(dir, name);
    };
    const b = put("b.json", { a: "1" });
    const o = put("o.json", { a: "1", x: "o" });
    const t = put("t.json", { a: "1", y: "t" });
    const ok = spawnSync("node", [SCRIPT, b, o, t, "-o", join(dir, "out.json")], {
      encoding: "utf8",
    });
    assert.equal(ok.status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "out.json"), "utf8")), {
      a: "1",
      x: "o",
      y: "t",
    });
    const t2 = put("t2.json", { a: "2" });
    const o2 = put("o2.json", { a: "3" });
    const bad = spawnSync("node", [SCRIPT, b, o2, t2], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /conflict at a/);
    const broken = put("broken.json", "{ nope");
    assert.equal(spawnSync("node", [SCRIPT, b, broken, t]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("as a git merge driver: a catalogue both branches added keys to merges with no conflict", () => {
  const dir = mkdtempSync(join(tmpdir(), "json-merge-git-"));
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      },
    });
  try {
    git("init", "-q", "-b", "main");
    git("config", "merge.json-keys.driver", `node ${SCRIPT} --driver %O %A %B %P`);
    git("config", "merge.generated.driver", `node ${SCRIPT} --generated %O %A %B %P`);
    writeFileSync(join(dir, ".gitattributes"), "en.json merge=json-keys\ngen.ts merge=generated\n");
    writeFileSync(join(dir, "en.json"), j({ "a.key": "A", "m.key": "M", "z.key": "Z" }));
    writeFileSync(join(dir, "gen.ts"), "export const v = 0;\n");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    git("switch", "-q", "-c", "other");
    writeFileSync(
      join(dir, "en.json"),
      j({ "a.key": "A", "b.key": "B", "m.key": "M", "z.key": "Z" }),
    );
    writeFileSync(join(dir, "gen.ts"), "export const v = 2;\n");
    git("commit", "-q", "-am", "other");
    git("switch", "-q", "main");
    writeFileSync(
      join(dir, "en.json"),
      j({ "a.key": "A", "m.key": "M", "n.key": "N", "z.key": "Z" }),
    );
    writeFileSync(join(dir, "gen.ts"), "export const v = 1;\n");
    git("commit", "-q", "-am", "main");
    git("merge", "-q", "--no-edit", "other");
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, "en.json"), "utf8"))), [
      "a.key",
      "b.key",
      "m.key",
      "n.key",
      "z.key",
    ]);
    // A generated file: ours kept, no conflict; regen:after-merge writes the real result.
    assert.equal(readFileSync(join(dir, "gen.ts"), "utf8"), "export const v = 1;\n");
    assert.equal(git("status", "--porcelain"), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
