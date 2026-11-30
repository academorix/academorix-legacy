import assert from "node:assert/strict";
import { test } from "node:test";

import type { InspectorHome, VisitChecklist } from "@academorix/oversight-api";

import {
  enqueueDraft,
  markFailed,
  markSent,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import { clockOf, overlayHome, overlayVisit, replyByDay } from "../visit-overlay.function.ts";

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };
const NOW = Date.parse("2026-11-17T09:30:00Z");
let n = 0;

function add(
  items: OutboxItem[],
  payload: OutboxPayload,
  more: Partial<OutboxDraft> = {},
): OutboxItem[] {
  n += 1;
  return enqueueDraft(
    items,
    { id: `i${n}`, ownerId: "o", inspectionId: "v1", key: `k${n}`, subject, payload, ...more },
    n,
    NOW,
  ).items;
}

const item = (id: string, answer: string | null = null, extra: object = {}) => ({
  id,
  textKey: `k-${id}`,
  source: "on_site",
  fromRecords: false,
  answer,
  photoList: [],
  ...extra,
});

function checklist(state: string = "in_progress"): VisitChecklist {
  return {
    inspection: { id: "v1", date: "2026-11-17", academy: { id: "a1", name: { en: "Elite" } } },
    state,
    sections: [
      {
        key: "facilities",
        items: [
          item("a"),
          item("b"),
          item("c", null, { recheck: { severity: "major", raisedOn: "2026-10-01" } }),
        ],
      },
    ],
    findings: [],
    severityRules: [
      { severity: "major", replyDays: 14 },
      { severity: "critical", replyHours: 48 },
    ],
    totals: { items: 3, answered: 0, fromRecords: 0, openFindings: 0 },
    packVersion: "1",
    canAnswer: true,
  } as unknown as VisitChecklist;
}

const answerOf = (itemId: string, answer: "met" | "not_met" = "met"): OutboxPayload => ({
  kind: "answer",
  itemId,
  answer,
});
const itemOf = (c: VisitChecklist, id: string) =>
  c.sections.flatMap((s) => s.items).find((i) => i.id === id)!;

test("a waiting answer is laid over the visit and marked as waiting; the read itself is not touched", () => {
  const base = checklist();
  const items = add([], answerOf("a"));
  const out = overlayVisit(base, items, { readAt: NOW });
  assert.equal(itemOf(out.checklist, "a").answer, "met");
  assert.equal(out.checklist.totals.answered, 1);
  assert.ok(out.pendingItems.has("a"));
  assert.equal(out.unsent, 1);
  assert.equal(itemOf(base, "a").answer, null);
});

test("the last answer to an item wins", () => {
  let items = add([], answerOf("a", "met"));
  items = add(items, answerOf("a", "not_met"));
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  assert.equal(itemOf(out.checklist, "a").answer, "not_met");
  assert.equal(out.checklist.totals.answered, 1);
});

test("an item the server refused is not laid over the visit, and the visit says someone must look", () => {
  let items = add([], answerOf("a"));
  items = markFailed(items, items[0]!.id, { reason: "invalid" });
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  assert.equal(itemOf(out.checklist, "a").answer, null);
  assert.equal(out.attention, 1);
});

test("a finding is listed with its reply date by the pack's rules and answers the item not met", () => {
  const items = add([], { kind: "finding", itemId: "b", severity: "major", what: "Exit blocked" });
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  const finding = out.checklist.findings[0]!;
  assert.equal(finding.what, "Exit blocked");
  assert.equal(finding.replyBy, "2026-12-01");
  assert.equal(itemOf(out.checklist, "b").answer, "not_met");
  assert.equal(itemOf(out.checklist, "b").findingId, finding.id);
  assert.ok(out.pendingFindings.has(finding.id));
});

test("the sign-off shows the visit as closed with the counts, and says it is waiting", () => {
  let items = add([], answerOf("a"));
  items = add(items, answerOf("b", "not_met"));
  items = add(items, answerOf("c"));
  items = add(items, { kind: "close", signature: "signed", representativeNote: "Thanks" });
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  assert.equal(out.checklist.state, "closed");
  assert.equal(out.checklist.report?.counts.met, 2);
  assert.equal(out.checklist.report?.counts.not_met, 1);
  assert.deepEqual(out.checklist.report?.closes, ["c"]);
  assert.equal(out.checklist.report?.signature, "signed");
  assert.ok(out.closePending);
  assert.match(out.checklist.report!.closedAt, /^\d\d:\d\d$/);
});

test("the arrival starts a visit that was not started", () => {
  const items = add([], { kind: "start" });
  const out = overlayVisit(checklist("not_started"), items, { readAt: NOW });
  assert.equal(out.checklist.state, "in_progress");
  assert.ok(out.startPending);
});

test("a sent item the read is older than still shows, and is no longer waiting; an older one is the read's", () => {
  let items = add([], answerOf("a"));
  items = markSent(items, items[0]!.id, NOW + 1_000);
  const newer = overlayVisit(checklist(), items, { readAt: NOW });
  assert.equal(itemOf(newer.checklist, "a").answer, "met");
  assert.equal(newer.pendingItems.size, 0);
  assert.equal(newer.unsent, 0);
  const older = overlayVisit(checklist(), items, { readAt: NOW + 2_000 });
  assert.equal(itemOf(older.checklist, "a").answer, null);
});

test("a photo waiting on the phone is listed on its item by name, with no file", () => {
  let items = add([], answerOf("a"));
  items = add(
    items,
    {
      kind: "photo",
      purpose: "visit_photo",
      name: "gate-ab12.jpg",
      type: "image/jpeg",
      size: 1,
      sha256: "ab",
    },
    { parentId: items[0]!.id },
  );
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  assert.deepEqual(itemOf(out.checklist, "a").photoList, [
    { name: "gate-ab12.jpg", state: "pending" },
  ]);
  assert.ok(out.pendingItems.has("a"));
});

test("the items of another visit are not laid over this one", () => {
  const items = add([], answerOf("a"), { inspectionId: "v2" });
  const out = overlayVisit(checklist(), items, { readAt: NOW });
  assert.equal(itemOf(out.checklist, "a").answer, null);
  assert.equal(out.unsent, 0);
});

test("reply by: days from the pack, hours rounded up to days, nothing for an unknown severity", () => {
  const rules = checklist().severityRules;
  assert.equal(replyByDay(rules, "major", "2026-11-17"), "2026-12-01");
  assert.equal(replyByDay(rules, "critical", "2026-11-17"), "2026-11-19");
  assert.equal(replyByDay(rules, "minor", "2026-11-17"), "2026-11-17");
});

test("a device time is a clock time", () => {
  assert.match(clockOf("2026-11-17T09:05:00Z"), /^\d\d:\d\d$/);
  assert.equal(clockOf("not a time"), "");
});

test("the day shows a visit started here as on site and one closed here as done", () => {
  const home = {
    visits: [
      { inspection: { id: "v1", status: "next" } },
      { inspection: { id: "v3", status: "next" } },
    ],
  } as unknown as InspectorHome;
  let items = add([], { kind: "start" });
  items = add(items, { kind: "close", signature: "signed" }, { inspectionId: "v3" });
  const out = overlayHome(home, items, { readAt: NOW });
  assert.equal(out.visits[0]!.inspection.status, "on_site");
  assert.equal(out.visits[1]!.inspection.status, "done");
  assert.equal(overlayHome(home, [], { readAt: NOW }), home);
});
