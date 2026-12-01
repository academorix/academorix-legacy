import assert from "node:assert/strict";
import { test } from "node:test";

import { lastReply, ticketPlace } from "../support-ticket-model.ts";

const m = (authorKind: "member" | "operator", createdAt: string, authorName = "Sam") => ({
  authorKind,
  authorName,
  createdAt,
});

test("a thread with only the opening message has no reply", () => {
  assert.deepEqual(lastReply([m("member", "2026-11-01T10:00:00Z")]), { kind: "none" });
  assert.deepEqual(lastReply([]), { kind: "none" });
});

test("the newest reply decides who replied last", () => {
  const t = [
    m("member", "2026-11-01T10:00:00Z"),
    m("operator", "2026-11-01T11:00:00Z"),
    m("member", "2026-11-01T12:00:00Z", "Lina"),
  ];
  assert.deepEqual(lastReply(t), { kind: "member", at: "2026-11-01T12:00:00Z", name: "Lina" });
  assert.deepEqual(lastReply(t.slice(0, 2)), { kind: "support", at: "2026-11-01T11:00:00Z" });
});

test("the place drops query and fragment", () => {
  assert.equal(ticketPlace("/billing/invoices?tab=due#x"), "/billing/invoices");
  assert.equal(ticketPlace("home"), "/home");
});
