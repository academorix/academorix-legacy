import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsiteActivityEntry, WebsiteFallbackItem } from "@academorix/api";

import {
  activityCsv,
  activityQuery,
  actorName,
  actorsIn,
  csvCell,
  describeEntry,
  EMPTY_ACTIVITY_FILTERS,
  hasActivityFilters,
  resultOf,
  sortFallbacks,
} from "../activity.function.ts";

const entry = (over: Partial<WebsiteActivityEntry> = {}): WebsiteActivityEntry => ({
  id: "a1",
  at: "2026-11-15T10:00:00.000Z",
  type: "page",
  action: "publish",
  subject: "/pricing",
  from: null,
  to: null,
  fields: ["en", "ar"],
  version: 14,
  reason: null,
  actorUserId: "usr_1",
  engineAuthor: null,
  source: "ops",
  ...over,
});

test("the query sends the period always and the rest only when set", () => {
  assert.deepEqual(activityQuery(EMPTY_ACTIVITY_FILTERS), { since: "7d", limit: 50 });
  assert.deepEqual(activityQuery({ ...EMPTY_ACTIVITY_FILTERS, type: "page", q: " x " }, "50"), {
    type: "page",
    q: "x",
    since: "7d",
    limit: 50,
    cursor: "50",
  });
  assert.equal(hasActivityFilters(EMPTY_ACTIVITY_FILTERS), false);
  assert.equal(hasActivityFilters({ ...EMPTY_ACTIVITY_FILTERS, actor: "usr_1" }), true);
});

test("an action word maps to a result, unknown ones read as changed", () => {
  assert.equal(resultOf("publish"), "published");
  assert.equal(resultOf("approve"), "approved");
  assert.equal(resultOf("something_new"), "changed");
});

test("what changed: languages, fields, status and redirects", () => {
  assert.equal(describeEntry(entry()).id, "pagePublished");
  assert.deepEqual(describeEntry(entry()).locales, ["en", "ar"]);
  assert.equal(describeEntry(entry({ fields: ["seo"] })).id, "pagePublishedFields");
  assert.equal(
    describeEntry(entry({ type: "status", action: "set", from: "live", to: "beta_invite" })).id,
    "statusChanged",
  );
  assert.equal(describeEntry(entry({ type: "redirect", action: "create" })).id, "redirectAdded");
  assert.equal(
    describeEntry(entry({ type: "promotion", action: "approve", reason: "ok ok ok ok" })).id,
    "withReason",
  );
});

test("who did it: the roster, the content engine, or nobody", () => {
  const names = { usr_1: "Omar Saleh" };
  assert.equal(actorName(entry(), names), "Omar Saleh");
  assert.equal(
    actorName(entry({ actorUserId: null, engineAuthor: { id: "e1", name: "Lina" } }), names),
    "Lina",
  );
  assert.equal(actorName(entry({ actorUserId: "usr_9" }), names), null);
  assert.deepEqual(actorsIn([entry(), entry({ id: "a2" })], names), [
    { id: "usr_1", name: "Omar Saleh" },
  ]);
});

test("the export defuses a formula and quotes commas", () => {
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  const csv = activityCsv([entry({ reason: "Fix, now" })], { usr_1: "Omar" });
  assert.ok(csv.startsWith("at,operator,type,subject,action,from,to,reason\n"));
  assert.ok(csv.includes('"Fix, now"'));
});

test("fallbacks list the oldest first, then the most reported", () => {
  const item = (id: string, since: string, hits: number): WebsiteFallbackItem => ({
    id,
    kind: "prices",
    where: "/pricing",
    visitorsSee: "code_copy",
    locale: null,
    since,
    lastSeen: since,
    hits,
    origin: "reported",
  });
  const sorted = sortFallbacks([
    item("b", "2026-11-13", 1),
    item("a", "2026-11-12", 1),
    item("c", "2026-11-12", 9),
  ]);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ["c", "a", "b"],
  );
});
