import assert from "node:assert/strict";
import { test } from "node:test";

import {
  enqueueDraft,
  isUrgent,
  markFailed,
  markSent,
  pickNext,
  settle,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };
let n = 0;
function add(items: OutboxItem[], payload: OutboxPayload, more: Partial<OutboxDraft> = {}) {
  n += 1;
  return enqueueDraft(
    items,
    { id: `u${n}`, ownerId: "o", inspectionId: "v1", key: `ukey-${n}`, subject, payload, ...more },
    n,
    1000,
  ).items;
}
const worry: OutboxPayload = {
  kind: "incident",
  incident: { kind: "child_safety_worry", at: "2026-11-18T10:00:00Z", statutoryReportMade: true },
};
const injury: OutboxPayload = {
  kind: "incident",
  incident: {
    kind: "injury",
    at: "2026-11-18T10:00:00Z",
    actionTaken: ["first_aid_given"],
    involved: ["coach"],
    where: "pitch",
  },
};
const finding: OutboxPayload = { kind: "finding", itemId: "b", severity: "major", what: "Exit" };

test("a worry, a danger and a threat are urgent; an injury and every other item are not", () => {
  const items = add(add([], worry), injury);
  assert.equal(isUrgent(items[0]!), true);
  assert.equal(isUrgent(items[1]!), false);
  assert.equal(isUrgent(add([], finding)[0]!), false);
});

test("an urgent incident is sent before the answers queued ahead of it", () => {
  let items = add([], finding);
  items = add(items, finding);
  items = add(items, worry);
  const next = pickNext(items, 2000, "o");
  assert.equal(next?.payload.kind, "incident");
  // An injury is not urgent: the queue's own order holds.
  let plain = add([], finding);
  plain = add(plain, injury);
  assert.equal(pickNext(plain, 2000, "o")?.payload.kind, "finding");
});

test("an earlier failure and the visit's close do not hold an urgent incident, but do hold an injury", () => {
  let items = add([], { kind: "close", signature: "declined", representativeNote: "no" });
  items = add(items, finding);
  items = add(items, worry);
  items = add(items, injury);
  // The close was sent, then a later item failed.
  items = markSent(items, items[0]!.id, 1500, {});
  items = markFailed(items, items[1]!.id, { reason: "refused" });
  const settled = settle(items);
  const byKind = (kind: string) =>
    settled.find((i) => i.payload.kind === "incident" && i.payload.incident.kind === kind)!;
  assert.equal(byKind("child_safety_worry").state, "queued");
  assert.equal(byKind("child_safety_worry").blockedBy, undefined);
  assert.equal(byKind("injury").state, "blocked");
});
