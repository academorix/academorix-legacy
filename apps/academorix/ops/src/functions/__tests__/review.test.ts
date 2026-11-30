import assert from "node:assert/strict";
import { test } from "node:test";

import { decisionProblem, hiddenFromSubject, NOTES_MAX } from "../review.function.ts";

const allowed = (a: string) => (a === "approve" ? ["documents_consistent"] : ["document_expired"]);

test("a decision needs an action, then a reason that action accepts", () => {
  assert.equal(decisionProblem({ action: null, reasonCode: null, notes: "" }, allowed), "action");
  assert.equal(
    decisionProblem({ action: "approve", reasonCode: null, notes: "" }, allowed),
    "reason",
  );
  assert.equal(
    decisionProblem({ action: "approve", reasonCode: "document_expired", notes: "" }, allowed),
    "reason",
  );
  assert.equal(
    decisionProblem({ action: "approve", reasonCode: "documents_consistent", notes: "" }, allowed),
    null,
  );
});

test("notes are capped", () => {
  const notes = "x".repeat(NOTES_MAX + 1);
  assert.equal(
    decisionProblem({ action: "reject", reasonCode: "document_expired", notes }, allowed),
    "notes",
  );
});

test("internal and anti-fraud codes never reach the person", () => {
  assert.equal(hiddenFromSubject("suspected_fraud"), true);
  assert.equal(hiddenFromSubject("document_expired"), false);
});
