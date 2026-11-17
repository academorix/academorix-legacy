import assert from "node:assert/strict";
import { test } from "node:test";

import { checkAllowList, checkSource, stripComments } from "./check-pickers.mjs";

const SELECT = `import { Select, ListBox } from "@heroui/react";\nexport const A = () => <Select />;`;
const NATIVE = `export const A = () => (\n  <label>\n    <select value="x"></select>\n  </label>\n);`;

test("a native select never passes, even with an allow entry", () => {
  const f = checkSource(NATIVE, { maxOptions: 4, reason: "x" });
  assert.equal(f.length, 1);
  assert.equal(f[0].line, 3);
  assert.match(f[0].why, /native <select>/);
  assert.equal(checkSource(NATIVE, undefined).length, 1);
});

test("a Pro NativeSelect never passes", () => {
  assert.equal(checkSource(`import { NativeSelect } from "x";`, undefined).length, 1);
});

test("a HeroUI Select outside the allow list fails", () => {
  const f = checkSource(SELECT, undefined);
  assert.equal(f.length, 1);
  assert.match(f[0].why, /not in the allow list/);
});

test("a HeroUI Select with eight options or fewer passes", () => {
  assert.deepEqual(checkSource(SELECT, { maxOptions: 8, reason: "x" }), []);
  assert.deepEqual(checkSource(SELECT, { maxOptions: 3, reason: "x" }), []);
});

test("a HeroUI Select over eight options fails unless it is a named exception", () => {
  assert.equal(checkSource(SELECT, { maxOptions: 9, reason: "x" }).length, 1);
  assert.equal(checkSource(SELECT, { reason: "x" }).length, 1);
  assert.deepEqual(checkSource(SELECT, { exception: true, reason: "x" }), []);
});

test("a ComboBox passes and words about a select in a comment are not findings", () => {
  const src = `// never a raw <select>\n/* <select> */\nimport { ComboBox } from "@heroui/react";\nexport const A = () => <ComboBox />;`;
  assert.deepEqual(checkSource(src, undefined), []);
  assert.equal(stripComments(src).includes("<select"), false);
});

test("a url with two slashes is not cut as a comment", () => {
  assert.equal(stripComments(`const u = "https://x.test/<select>";`).includes("<select>"), true);
});

test("the allow list needs a reason and a count of eight or fewer, or an exception", () => {
  assert.deepEqual(checkAllowList([{ file: "a.tsx", maxOptions: 8, reason: "short" }]), []);
  assert.deepEqual(checkAllowList([{ file: "a.tsx", exception: true, reason: "drawn so" }]), []);
  assert.equal(checkAllowList([{ file: "a.tsx", maxOptions: 8 }]).length, 1);
  assert.equal(checkAllowList([{ file: "a.tsx", maxOptions: 9, reason: "r" }]).length, 1);
  assert.equal(checkAllowList([{ file: "a.tsx", reason: "r" }]).length, 1);
  assert.equal(
    checkAllowList([
      { file: "a.tsx", maxOptions: 2, reason: "r" },
      { file: "a.tsx", maxOptions: 2, reason: "r" },
    ]).length,
    1,
  );
});
