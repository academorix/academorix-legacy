import assert from "node:assert/strict";
import { test } from "node:test";

import {
  academyAttention,
  billingByTenant,
  daysUntil,
  healthSignals,
  inviteCounts,
  leadCounts,
  overriddenFlags,
  planCounts,
  recentTrail,
  segmentCounts,
  trialsEnding,
  usageRanking,
  type TenantLike,
} from "./dashboard.ts";

const NOW = Date.parse("2026-11-10T12:00:00Z");
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString();

const tenant = (id: string, patch: Partial<TenantLike> = {}): TenantLike => ({
  id,
  name: id.toUpperCase(),
  status: "active",
  plan: "club",
  planStatus: "active",
  trialEndsAt: null,
  createdAt: day(-90),
  ...patch,
});

test("academies are counted by the segment the Academies screen filters on", () => {
  const tenants = [
    tenant("a"),
    tenant("b", { planStatus: "trialing", trialEndsAt: day(20) }),
    tenant("c", { status: "suspended" }),
    tenant("d", { status: "setup" }),
    tenant("e"),
    tenant("f", { planStatus: "read_only" }),
  ];
  const billing = billingByTenant([
    { tenantId: "e", billingStatus: "past_due", cancelAtPeriodEnd: false },
  ]);
  assert.deepEqual(segmentCounts(tenants, billing), {
    trial: 1,
    active: 1,
    pastDue: 1,
    readOnly: 1,
    suspended: 1,
    setup: 1,
  });
});

test("plans are counted, most first", () => {
  const counts = planCounts([
    tenant("a"),
    tenant("b", { plan: "pro" }),
    tenant("c"),
    tenant("d", { plan: null }),
  ]);
  assert.deepEqual(counts[0], { plan: "club", count: 2 });
  assert.equal(counts.length, 3);
});

test("days until rounds up and is negative once past", () => {
  assert.equal(daysUntil(day(3), NOW), 3);
  assert.equal(daysUntil(day(-2), NOW), -2);
  assert.equal(daysUntil(null, NOW), null);
  assert.equal(daysUntil("not a date", NOW), null);
});

test("trials ending within a week come soonest first, ended ones included", () => {
  const list = trialsEnding(
    [
      tenant("late", { planStatus: "trialing", trialEndsAt: day(6) }),
      tenant("far", { planStatus: "trialing", trialEndsAt: day(30) }),
      tenant("ended", { planStatus: "trialing", trialEndsAt: day(-1) }),
      tenant("paying", { trialEndsAt: day(2) }),
      tenant("held", { planStatus: "trialing", trialEndsAt: day(1), status: "suspended" }),
    ],
    NOW,
  );
  assert.deepEqual(
    list.map((x) => [x.tenant.id, x.daysLeft]),
    [
      ["ended", -1],
      ["late", 6],
    ],
  );
});

test("attention lists one reason per academy, serious first", () => {
  const items = academyAttention(
    [
      tenant("ok"),
      tenant("sus", { status: "suspended" }),
      tenant("soon", { planStatus: "trialing", trialEndsAt: day(2) }),
      tenant("over", { planStatus: "trialing", trialEndsAt: day(-3) }),
      tenant("stuck", { status: "setup", createdAt: day(-10) }),
      tenant("fresh", { status: "setup", createdAt: day(-1) }),
      tenant("due"),
      tenant("ro", { planStatus: "read_only" }),
      tenant("leaving"),
    ],
    [
      { tenantId: "due", billingStatus: "past_due", cancelAtPeriodEnd: false },
      { tenantId: "leaving", billingStatus: "active", cancelAtPeriodEnd: true },
    ],
    NOW,
  );
  assert.deepEqual(
    items.map((i) => [i.tenantId, i.kind]),
    [
      ["over", "trial_ended"],
      ["due", "past_due"],
      ["sus", "suspended"],
      ["soon", "trial_ending"],
      ["ro", "read_only"],
      ["leaving", "cancelling"],
      ["stuck", "stuck_setup"],
    ],
  );
  assert.equal(items.find((i) => i.tenantId === "stuck")?.days, 10);
  assert.ok(!items.some((i) => i.tenantId === "fresh" || i.tenantId === "ok"));
});

test("open invites are counted, with those about to expire", () => {
  const out = inviteCounts(
    [
      { status: "open", expiresAt: day(2) },
      { status: "open", expiresAt: day(30) },
      { status: "revoked", expiresAt: day(1) },
      { status: "redeemed", expiresAt: day(1) },
    ],
    NOW,
  );
  assert.deepEqual(out, { open: 2, expiringSoon: 1 });
});

test("leads are counted per stage and unknown stages are ignored", () => {
  assert.deepEqual(
    leadCounts([{ stage: "setup" }, { stage: "setup" }, { stage: "lapsed" }, { stage: "x" }]),
    {
      setup: 2,
      exploring: 0,
      activated: 0,
      lapsed: 1,
    },
  );
});

test("health signals name what is wrong and stay empty when all is clear", () => {
  const clear = {
    deliveries: { failed24h: [], overdueQueued: 0, failedJobs24h: [] },
    platform: { state: "operational" },
    openTickets: 0,
    reviewSeed: null,
  };
  assert.deepEqual(healthSignals(clear), []);
  const bad = healthSignals({
    deliveries: {
      failed24h: [{ count: 2 }, { count: 3 }],
      overdueQueued: 4,
      failedJobs24h: [{ count: 1 }],
    },
    platform: { state: "maintenance" },
    openTickets: 1,
    reviewSeed: { status: "failed" },
  });
  assert.deepEqual(
    bad.map((s) => [s.kind, s.count]),
    [
      ["failed_deliveries", 5],
      ["failed_jobs", 1],
      ["review_seed_failed", null],
      ["maintenance", null],
      ["overdue_queue", 4],
    ],
  );
  assert.equal(healthSignals({ ...clear, deliveries: null })[0]?.kind, "deliveries_unavailable");
});

test("the trail is newest first and limited", () => {
  const trail = [
    { id: "1", at: day(-3) },
    { id: "2", at: day(-1) },
    { id: "3", at: day(-2) },
  ];
  assert.deepEqual(
    recentTrail(trail, 2).map((e) => e.id),
    ["2", "3"],
  );
  assert.deepEqual(
    trail.map((e) => e.id),
    ["1", "2", "3"],
  );
});

test("overridden flags are those with a platform override", () => {
  assert.equal(
    overriddenFlags([{ override: null }, { override: true }, { override: false }, { override: 0 }]),
    3,
  );
});

test("usageRanking lists academies by athletes, skips unreported ones, and gives the share of the cap", () => {
  const row = (id: string, athletes: number | null, cap: number | null) => ({
    id,
    name: id.toUpperCase(),
    usage: { athletes },
    limits: { athletes: cap },
  });
  const ranked = usageRanking(
    [
      row("a", 50, 100),
      row("b", null, 100),
      row("c", 200, null),
      row("d", 0, 10),
      row("e", 50, 50),
    ],
    3,
  );
  assert.deepEqual(
    ranked.map((r) => [r.id, r.share]),
    [
      ["c", null],
      ["a", 0.5],
      ["e", 1],
    ],
  );
});
