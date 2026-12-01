import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * The policy text toolbar reads the textarea's selection (a ref) only when a button is pressed, never
 * while the component renders. Each tool is data (`edit` makes the new text from the text and the
 * selection) and the button's own handler applies it; no function that reads the ref is stored in a
 * list that render walks.
 */
const src = readFileSync(
  new URL("../../components/website/policy-text-field.tsx", import.meta.url),
  "utf8",
);

test("the four tools are edits, applied from the button's own press handler", () => {
  assert.equal((src.match(/^\s+edit: \(v: string, f: number, to: number\)/gm) ?? []).length, 4);
  assert.ok(src.includes("onPress={() => apply(x.edit)}"));
  assert.equal(src.includes("run:"), false);
  assert.equal(src.includes("onPress={x.run}"), false);
});

test("the ref is read inside apply and nowhere else", () => {
  assert.equal((src.match(/ref\.current/g) ?? []).length, 1);
  const apply = src.slice(src.indexOf("const apply ="), src.indexOf("const tools ="));
  assert.ok(apply.includes("ref.current"));
});
