import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterByKinds,
  groupByDay,
  kindOfAudit,
  newestFirst,
  presentKinds,
  showsFilters,
  type TimelineRow,
} from "../record-timeline-model";

const at = (d: string) => new Date(d).toISOString();
const rows: TimelineRow[] = [
  { id: "a", at: at("2026-11-15T09:00:00"), kind: "notes" },
  { id: "b", at: at("2026-11-17T08:00:00"), kind: "changes" },
  { id: "c", at: at("2026-11-17T10:00:00"), kind: "money" },
  { id: "d", at: at("2026-11-16T10:00:00"), kind: "notes" },
];

test("kindOfAudit reads module and noun", () => {
  assert.equal(kindOfAudit({ action: "invoice.refunded", module: "billing" }), "money");
  assert.equal(kindOfAudit({ action: "message.sent", module: "communication" }), "messages");
  assert.equal(kindOfAudit({ action: "attendance.marked", module: "scheduling" }), "attendance");
  assert.equal(kindOfAudit({ action: "athlete.updated", module: "athletes" }), "changes");
});

test("newest first, ties by id", () => {
  assert.deepEqual(
    newestFirst(rows).map((r) => r.id),
    ["c", "b", "d", "a"],
  );
});

test("present kinds keep canonical order; filters need a choice", () => {
  assert.deepEqual(presentKinds(rows), ["notes", "changes", "money"]);
  assert.equal(showsFilters(["notes"]), false);
  assert.equal(showsFilters(["notes", "money"]), true);
});

test("an empty selection is all", () => {
  assert.equal(filterByKinds(rows, new Set()).length, 4);
  assert.deepEqual(
    filterByKinds(rows, new Set(["notes" as const])).map((r) => r.id),
    ["a", "d"],
  );
});

test("groups by local day with today and yesterday", () => {
  const g = groupByDay(rows, new Date("2026-11-17T12:00:00"));
  assert.deepEqual(
    g.map((x) => x.relation),
    ["today", "yesterday", "earlier"],
  );
  assert.deepEqual(
    g[0]!.rows.map((r) => r.id),
    ["c", "b"],
  );
});
