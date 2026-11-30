import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { MAX_SHORT_LIST, checkAllowList, checkSource } from "../check-pickers.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "check-pickers.mjs");
const SELECT = `import { Select, ListBox } from "@heroui/react";\nexport const A = () => <Select />;`;
const NATIVE = `export const A = () => (\n  <label>\n    <select value="x"></select>\n  </label>\n);`;

test("the short list is seven options, as ui.md says", () => {
  assert.equal(MAX_SHORT_LIST, 7);
});

test("a native select never passes, even with an allow entry", () => {
  const f = checkSource(NATIVE, { maxOptions: 4, reason: "x" });
  assert.equal(f.length, 1);
  assert.equal(f[0].line, 3);
  assert.match(f[0].why, /native <select>/);
  assert.equal(checkSource(NATIVE, undefined).length, 1);
});

test("a Pro NativeSelect never passes", () => {
  assert.equal(checkSource(`import { NativeSelect } from "x";`, undefined).length, 1);
  assert.equal(
    checkSource(`import { A } from "@heroui-pro/react/native-select";`, undefined).length,
    1,
  );
});

test("a HeroUI Select outside the allow list fails", () => {
  const f = checkSource(SELECT, undefined);
  assert.equal(f.length, 1);
  assert.match(f[0].why, /not in the allow list/);
});

test("a HeroUI Select with seven options or fewer passes", () => {
  assert.deepEqual(checkSource(SELECT, { maxOptions: 7, reason: "x" }), []);
  assert.deepEqual(checkSource(SELECT, { maxOptions: 3, reason: "x" }), []);
});

test("a HeroUI Select over seven options fails unless it is a named exception", () => {
  assert.equal(checkSource(SELECT, { maxOptions: 8, reason: "x" }).length, 1);
  assert.equal(checkSource(SELECT, { reason: "x" }).length, 1);
  assert.deepEqual(checkSource(SELECT, { exception: true, reason: "x" }), []);
});

test("an aliased HeroUI Select import is still a Select", () => {
  const src = `import { Select as Pick } from "@heroui/react";\nexport const A = () => <Pick />;`;
  assert.equal(checkSource(src, undefined).length, 1);
});

test("options written in the file are counted against the entry", () => {
  const three = `${SELECT}\nexport const B = () => (<Select><ListBox><ListBox.Item id="a" /><ListBox.Item id="b" /><ListBox.Item id="c" /></ListBox></Select>);`;
  assert.deepEqual(checkSource(three, { maxOptions: 3, reason: "x" }), []);
  const f = checkSource(three, { maxOptions: 2, reason: "x" });
  assert.equal(f.length, 1);
  assert.match(f[0].why, /writes 3 options/);
  const mapped = `${SELECT}\nconst OPTS = ["a","b","c","d"];\nexport const B = () => (<Select>{OPTS.map((o) => <ListBox.Item key={o} id={o} />)}</Select>);`;
  assert.equal(checkSource(mapped, { maxOptions: 3, reason: "x" }).length, 1);
  assert.deepEqual(checkSource(mapped, { maxOptions: 4, reason: "x" }), []);
  // A list that comes from content cannot be counted here: the entry's number stands.
  const content = `${SELECT}\nexport const B = ({ c }) => (<Select>{c.map((o) => <ListBox.Item key={o.id} id={o.id} />)}</Select>);`;
  assert.deepEqual(checkSource(content, { maxOptions: 2, reason: "x" }), []);
});

test("the words in a comment, a string or a template are not findings", () => {
  const src = [
    "// never a raw <select>",
    "/* <select> */",
    'const a = "<select> and /* not a comment";',
    'const b = `<select value="x"> ${1} //`;',
    'import { ComboBox } from "@heroui/react";',
    "export const A = () => <ComboBox />;",
  ].join("\n");
  assert.deepEqual(checkSource(src, undefined), []);
  // A "/*" inside a string must not swallow the select that follows it.
  const after = `const a = "/*";\nexport const A = () => <select />;\nconst b = "*/";`;
  assert.equal(checkSource(after, undefined).length, 1);
});

test("the allow list needs a reason and a count of seven or fewer, or an exception", () => {
  assert.deepEqual(checkAllowList([{ file: "a.tsx", maxOptions: 7, reason: "short" }]), []);
  assert.deepEqual(checkAllowList([{ file: "a.tsx", exception: true, reason: "drawn so" }]), []);
  assert.equal(checkAllowList([{ file: "a.tsx", maxOptions: 7 }]).length, 1);
  assert.equal(checkAllowList([{ file: "a.tsx", maxOptions: 8, reason: "r" }]).length, 1);
  assert.equal(checkAllowList([{ file: "a.tsx", reason: "r" }]).length, 1);
  assert.equal(
    checkAllowList([
      { file: "a.tsx", maxOptions: 2, reason: "r" },
      { file: "a.tsx", maxOptions: 2, reason: "r" },
    ]).length,
    1,
  );
});

/** Runs the script on a fixture folder under os.tmpdir() (never in the repo). */
function run(files, allow = [], roots = ["src"]) {
  const dir = mkdtempSync(join(tmpdir(), "check-pickers-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "allow.json"), JSON.stringify(allow));
    const r = spawnSync(
      process.execPath,
      [SCRIPT, "--base", dir, "--allow", join(dir, "allow.json"), ...roots],
      { encoding: "utf8" },
    );
    return { code: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the script exits 1 on a native select and 0 on a clean tree", () => {
  const bad = run({ "src/a.tsx": NATIVE });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /src\/a\.tsx:3/);
  const clean = run({ "src/a.tsx": `export const A = () => <input />;` });
  assert.equal(clean.code, 0);
  assert.match(clean.out, /ok \(1 files/);
});

test("the script exits 1 on a stale allow entry and 0 on a listed short Select", () => {
  const entry = { file: "src/a.tsx", maxOptions: 3, reason: "three fixed options" };
  assert.equal(run({ "src/a.tsx": SELECT }, [entry]).code, 0);
  const stale = run({ "src/a.tsx": `export const A = () => <input />;` }, [entry]);
  assert.equal(stale.code, 1);
  assert.match(stale.out, /stale allow entry/);
});

test("a scan of nothing never passes: no file, or a missing root, is exit 2", () => {
  const empty = run({ "src/readme.txt": "nothing to read" });
  assert.equal(empty.code, 2);
  assert.match(empty.out, /no file was scanned/);
  const missing = run({ "src/a.tsx": "export {};" }, [], ["nowhere"]);
  assert.equal(missing.code, 2);
});
