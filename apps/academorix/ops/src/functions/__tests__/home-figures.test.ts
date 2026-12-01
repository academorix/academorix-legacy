import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FAILED_PAYMENT_DAYS,
  RECENT_RELEASES,
  SIGNAL_TARGET,
  failedPaymentAcademies,
  recentReleases,
  type ReleaseEntryLike,
  type ReleaseSourceLike,
} from "../home-figures.ts";

const NOW = Date.parse("2026-11-29T09:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

test("failed payments count academies whose last payment failed in the last 30 days", () => {
  const subs = [
    { lastPaymentFailedAt: daysAgo(1) },
    { lastPaymentFailedAt: daysAgo(FAILED_PAYMENT_DAYS) },
    { lastPaymentFailedAt: daysAgo(FAILED_PAYMENT_DAYS + 1) },
    { lastPaymentFailedAt: null },
  ];
  assert.equal(failedPaymentAcademies(subs, NOW), 2);
});

test("failed payments skip an unreadable date and a time after now", () => {
  const subs = [
    { lastPaymentFailedAt: "not a date" },
    { lastPaymentFailedAt: new Date(NOW + 60_000).toISOString() },
  ];
  assert.equal(failedPaymentAcademies(subs, NOW), 0);
  assert.equal(failedPaymentAcademies([], NOW), 0);
});

test("each health signal leads to the page that deals with it", () => {
  assert.equal(SIGNAL_TARGET.failed_jobs, "/jobs");
  assert.equal(SIGNAL_TARGET.failed_deliveries, "/jobs");
  assert.equal(SIGNAL_TARGET.overdue_queue, "/jobs");
  assert.equal(SIGNAL_TARGET.maintenance, "/announcements");
  assert.equal(SIGNAL_TARGET.review_seed_failed, "/health");
  assert.equal(SIGNAL_TARGET.deliveries_unavailable, "/health");
});

interface Entry extends ReleaseEntryLike {
  id: string;
}

const entry = (id: string, version: string | null, at: string | null): Entry => ({
  id,
  kind: "store_live",
  version,
  at,
});

const source = (
  entries: Entry[],
  state: ReleaseSourceLike<Entry>["state"] = "ok",
): ReleaseSourceLike<Entry> => ({ state, entries });

test("recent releases are the newest timed lines across sources, newest first", () => {
  const sources = [
    source([entry("ios", "1.8.2", daysAgo(0)), entry("ios-review", "1.9.0", daysAgo(1))]),
    source([entry("web", "2026.11.20", daysAgo(9))]),
    source([entry("eas", "1.8.1", daysAgo(3)), entry("eas-old", "1.8.0", daysAgo(20))]),
  ];
  assert.deepEqual(
    recentReleases(sources).map((e) => e.id),
    ["ios", "ios-review", "eas", "web"],
  );
  assert.equal(recentReleases(sources).length, RECENT_RELEASES);
  assert.deepEqual(
    recentReleases(sources, 2).map((e) => e.id),
    ["ios", "ios-review"],
  );
});

test("recent releases leave out lines without a version or a time and sources not read", () => {
  const sources = [
    source([entry("no-version", null, daysAgo(0)), entry("no-time", "1.0.0", null)]),
    source([entry("bad-time", "1.0.1", "soon")]),
    source([entry("off", "9.9.9", daysAgo(0))], "not_connected"),
    source([entry("down", "9.9.8", daysAgo(0))], "unavailable"),
  ];
  assert.deepEqual(recentReleases(sources), []);
  assert.deepEqual(recentReleases([source([entry("a", "1.0.0", daysAgo(0))])], 0), []);
});
