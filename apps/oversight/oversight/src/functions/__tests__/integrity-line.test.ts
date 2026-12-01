import assert from "node:assert/strict";
import { test } from "node:test";

import { emptyIntegrity, integrityOf, integrityProblem } from "../integrity-line.function.ts";

test("the integrity line is required: nothing chosen is a problem", () => {
  assert.equal(integrityProblem(emptyIntegrity()), "choose");
  assert.equal(integrityOf(emptyIntegrity()), undefined);
});

test("nothing offered needs no words and is sent as such", () => {
  const d = { offered: "none" as const, declaration: "left over" };
  assert.equal(integrityProblem(d), null);
  assert.deepEqual(integrityOf(d), { offered: "none" });
});

test("a declaration needs words, within 300 characters, and names no person", () => {
  assert.equal(integrityProblem({ offered: "declared", declaration: " " }), "declaration");
  assert.equal(integrityProblem({ offered: "declared", declaration: "x".repeat(301) }), "long");
  assert.equal(
    integrityProblem({ offered: "declared", declaration: "A gift from someone@example.org" }),
    "person",
  );
  const ok = { offered: "declared" as const, declaration: " A box of sweets from the owner " };
  assert.equal(integrityProblem(ok), null);
  assert.deepEqual(integrityOf(ok), {
    offered: "declared",
    declaration: "A box of sweets from the owner",
  });
});
