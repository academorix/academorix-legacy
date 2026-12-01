import assert from "node:assert/strict";
import { test } from "node:test";

import { isCode } from "../record-code.function.ts";

test("a licence number, a case and a request are codes", () => {
  for (const code of ["SP-AUH-2024-0618", "CC-2026-027", "REQ-2026-0115", "APP-2026-0207"])
    assert.equal(isCode(code), true, code);
});

test("a phone number, an address, a sentence and a missing value are not", () => {
  for (const other of [
    "+971 4 555 0100",
    "name@organisation.example",
    "Case CC-2026-027: Commit",
    "",
  ])
    assert.equal(isCode(other), false, other);
  assert.equal(isCode(undefined), false);
  assert.equal(isCode(42), false);
});
