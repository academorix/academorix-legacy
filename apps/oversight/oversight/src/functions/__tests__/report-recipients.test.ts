import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReportRecipient, ReportRecipientInput } from "@academorix/oversight-api";

import {
  addRecipient,
  errorsAfterRemoval,
  notChosen,
  recipientErrors,
  recipientKey,
  recipientsToInput,
  removeRecipientAt,
  sameRecipients,
} from "../report-recipients.function.ts";

const official = (id: string): ReportRecipientInput => ({ kind: "official", id });
const role = (r: string): ReportRecipientInput => ({ kind: "role", role: r as never });
const address = (a: string): ReportRecipientInput => ({ kind: "address", address: a });

test("a recipient has one key whichever way an address was written", () => {
  assert.equal(
    recipientKey(address("  Desk@Nysa.Example ")),
    recipientKey(address("desk@nysa.example")),
  );
  assert.notEqual(recipientKey(official("a")), recipientKey(role("a")));
});

test("the saved recipients become the form's list, one input per kind", () => {
  const saved: ReportRecipient[] = [
    {
      kind: "official",
      official: { id: "ofc_1", name: { en: "Sample Official" }, initials: "SO" },
    },
    { kind: "role", role: "inspector", officials: 3 },
    { kind: "address", address: "desk@nysa.example" },
  ];
  assert.deepEqual(recipientsToInput(saved), [
    official("ofc_1"),
    role("inspector"),
    address("desk@nysa.example"),
  ]);
});

test("the same recipients in another order are the same list", () => {
  assert.equal(sameRecipients([official("a"), role("x")], [role("x"), official("a")]), true);
  assert.equal(sameRecipients([official("a")], [official("a"), role("x")]), false);
  assert.equal(sameRecipients([address("A@b.example")], [address("a@b.example")]), true);
});

test("a recipient is added once, trimmed, and never past the limit", () => {
  const first = addRecipient([], address("  desk@nysa.example "), 2);
  assert.deepEqual(first, { ok: true, list: [address("desk@nysa.example")] });
  assert.deepEqual(addRecipient([address("desk@nysa.example")], address("DESK@nysa.example"), 2), {
    ok: false,
    reason: "duplicate",
  });
  assert.deepEqual(addRecipient([], address("   "), 2), { ok: false, reason: "empty" });
  assert.deepEqual(addRecipient([official("a"), role("x")], official("b"), 2), {
    ok: false,
    reason: "too_many",
  });
});

test("removing a recipient takes that one only", () => {
  assert.deepEqual(removeRecipientAt([official("a"), role("x"), official("b")], 1), [
    official("a"),
    official("b"),
  ]);
});

test("the server's fields say the list, or which recipient by its place", () => {
  const e = recipientErrors([
    "schedule",
    "recipients",
    "recipients.2",
    "recipients.10",
    "recipientsX",
  ]);
  assert.equal(e.list, true);
  assert.deepEqual(
    [...e.at].sort((a, b) => a - b),
    [2, 10],
  );
  assert.deepEqual(recipientErrors(["format"]), { list: false, at: new Set() });
});

test("a removal moves the marked places down and drops the removed one's mark", () => {
  const e = recipientErrors(["recipients.0", "recipients.1", "recipients.3"]);
  const after = errorsAfterRemoval(e, 1);
  assert.deepEqual(
    [...after.at].sort((a, b) => a - b),
    [0, 2],
  );
});

test("what is offered leaves out what is chosen", () => {
  const roles = [{ role: "a" }, { role: "b" }];
  assert.deepEqual(
    notChosen(roles, [role("a")], (r) => `role:${r.role}`),
    [{ role: "b" }],
  );
});
