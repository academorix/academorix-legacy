import assert from "node:assert/strict";
import { test } from "node:test";

import {
  academyAttention,
  daysUntil,
  healthDays,
  healthSignals,
  inviteCounts,
  leadCounts,
  overriddenFlags,
  planCounts,
  recentTrail,
  trialsEnding,
  usageRanking,
  type TenantLike,
} from "../dashboard.function.ts";

const NOW = Date.parse("2026-11-10T12:00:00Z");
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString();

const tenant = (id: string, patch: Partial<TenantLike> = {}): TenantLike => ({
  id,
  name: id.toUpperCase(),
  status: "active",
  live: true,
  plan: "club",
  planStatus: "active",
  trialEndsAt: null,
  createdAt: day(-90),
  ...patch,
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
      tenant("bye", { planStatus: "trialing", trialEndsAt: day(1), status: "closing" }),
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

test("an academy with open safeguarding cases and no lead is listed first, as a danger", () => {
  const items = academyAttention(
    [
      tenant("quiet"),
      tenant("sus", { status: "suspended" }),
      tenant("nolead", { noSafeguardingLead: true }),
      tenant("unknown", { noSafeguardingLead: null }),
      tenant("fine", { noSafeguardingLead: false }),
    ],
    [],
    NOW,
  );
  assert.deepEqual(
    items.map((i) => [i.tenantId, i.kind, i.severity]),
    [
      ["nolead", "no_safeguarding_lead", "danger"],
      ["sus", "suspended", "danger"],
    ],
  );
});

test("no safeguarding lead never hides a suspended or past-due academy: both are listed, the lead first", () => {
  const items = academyAttention(
    [
      tenant("both", { status: "suspended", noSafeguardingLead: true }),
      tenant("late", { planStatus: "past_due", noSafeguardingLead: true }),
    ],
    [],
    NOW,
  );
  const of = (id: string) => items.filter((i) => i.tenantId === id).map((i) => i.kind);
  assert.deepEqual(of("both"), ["no_safeguarding_lead", "suspended"]);
  assert.ok(of("late").includes("no_safeguarding_lead"));
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
});

test("attention lists one reason per academy, serious first", () => {
  const items = academyAttention(
    [
      tenant("ok"),
      tenant("sus", { status: "suspended" }),
      tenant("bye", { status: "closing" }),
      tenant("soon", { planStatus: "trialing", trialEndsAt: day(2) }),
      tenant("over", { planStatus: "trialing", trialEndsAt: day(-3) }),
      tenant("stuck", {
        live: false,
        planStatus: "trialing",
        trialEndsAt: day(20),
        createdAt: day(-10),
      }),
      tenant("fresh", { live: false, createdAt: day(-1) }),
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
      ["bye", "closing"],
      ["stuck", "stuck_setup"],
    ],
  );
  assert.equal(items.find((i) => i.tenantId === "stuck")?.days, 10);
  assert.ok(!items.some((i) => i.tenantId === "fresh" || i.tenantId === "ok"));
});

test("a trial ending in an academy still setting up is not hidden by its setup", () => {
  const items = academyAttention(
    [
      tenant("new", {
        live: false,
        planStatus: "trialing",
        trialEndsAt: day(2),
        createdAt: day(-13),
      }),
    ],
    [],
    NOW,
  );
  assert.deepEqual(
    items.map((i) => [i.kind, i.days]),
    [["trial_ending", 2]],
  );
});

test("a live academy is never 'stuck in setup', however old", () => {
  const items = academyAttention([tenant("live", { createdAt: day(-40) })], [], NOW);
  assert.deepEqual(items, []);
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

test("health history: one entry per UTC day, oldest first; trouble, ok or no sample (I3)", () => {
  const now = Date.parse("2026-11-11T15:00:00Z");
  const ok = { platform: "operational", failedDeliveries: 0, overdueQueued: 0, failedJobs: 0 };
  const days = healthDays(
    [
      { ...ok, sampledAt: "2026-11-11T13:00:00.000Z" },
      { ...ok, sampledAt: "2026-11-11T14:00:00.000Z", failedDeliveries: 2 },
      { ...ok, sampledAt: "2026-11-10T09:00:00.000Z" },
      { ...ok, sampledAt: "2026-11-09T09:00:00.000Z", platform: "maintenance" },
      { ...ok, sampledAt: "2026-11-01T09:00:00.000Z", failedJobs: 1 },
    ],
    now,
    3,
  );
  assert.deepEqual(days, [
    { day: "2026-11-09", state: "trouble", hours: 1, troubleHours: 1 },
    { day: "2026-11-10", state: "ok", hours: 1, troubleHours: 0 },
    { day: "2026-11-11", state: "trouble", hours: 2, troubleHours: 1 },
  ]);
  assert.equal(
    healthDays([], now, 2).every((d) => d.state === "none"),
    true,
  );
});
