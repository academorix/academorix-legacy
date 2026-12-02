import assert from "node:assert/strict";
import { test } from "node:test";

import { nextTypeModules } from "../type-modules.function.ts";

const rows = [
  { key: "competition", label: "Competition", added: false },
  { key: "medical", label: "Medical status", added: true },
  { key: "frontDesk", label: "Front desk", added: false },
];

test("adding a module sends every added key plus the new one, in the server's order", () => {
  assert.deepEqual(nextTypeModules(rows, "frontDesk"), ["medical", "frontDesk"]);
});

test("removing a module sends the others only", () => {
  assert.deepEqual(nextTypeModules(rows, "medical"), []);
});

test("a key the server did not list changes nothing", () => {
  assert.deepEqual(nextTypeModules(rows, "safeguarding"), ["medical"]);
});
