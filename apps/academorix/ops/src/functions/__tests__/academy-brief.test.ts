import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorSubscription, OperatorTenant, OperatorTenantDetail } from "@academorix/api";

import { academyBrief, needsLook, toneOf } from "../academy-brief.ts";

/* ACA-2634: the Ops academy page's Assistant brief, worked out from the academy's own figures. */

const now = new Date("2026-11-30T09:41:00.000Z");

type Input = Parameters<typeof academyBrief>[0];

const TENANT: OperatorTenant = {
  id: "ten_a",
  name: "Elite Sports Academy",
  slug: "elite",
  status: "active",
  plan: "business",
  planStatus: "active",
  trialEndsAt: null,
  country: "AE",
  dataRegion: "uae",
  createdAt: "2026-09-02T00:00:00.000Z",
  live: true,
  liveAt: "2026-09-10T00:00:00.000Z",
  usage: { branches: 2, athletes: 412, staffLogins: 23 },
  limits: { branches: null, athletes: 750, staffLogins: null },
  noSafeguardingLead: false,
};

const SUBSCRIPTION: OperatorSubscription = {
  tenantId: "ten_a",
  name: "Elite Sports Academy",
  slug: "elite",
  plan: "business",
  planStatus: "active",
  trialEndsAt: null,
  interval: "month",
  billingStatus: "active",
  currentPeriodEnd: "2026-12-01T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  lastPaymentFailedAt: null,
};

function detail(o: {
  tenant?: Partial<OperatorTenant>;
  subscription?: Partial<OperatorSubscription> | null;
  usageCounters?: OperatorTenantDetail["usageCounters"];
  billing?: OperatorTenantDetail["billing"];
}): Input {
  return {
    tenant: { ...TENANT, ...o.tenant },
    subscription: o.subscription === null ? null : { ...SUBSCRIPTION, ...o.subscription },
    usageCounters: o.usageCounters ?? {
      aiCredits: {
        tokenPriced: true,
        used: 500,
        allowance: 2_000,
        remaining: 1_500,
        resetsAt: "2026-12-01T00:00:00.000Z",
      },
      texts: { used: 10, limit: 100, ownAccount: false, resetsAt: "2026-12-01T00:00:00.000Z" },
    },
    billing: o.billing ?? null,
  };
}

test("toneOf: near from 80 percent, over at the allowance, fine without one", () => {
  assert.equal(toneOf(79, 100), "ok");
  assert.equal(toneOf(80, 100), "near");
  assert.equal(toneOf(100, 100), "over");
  assert.equal(toneOf(120, 100), "over");
  assert.equal(toneOf(5_000, null), "ok");
  assert.equal(toneOf(1, 0), "ok");
});

test("a healthy academy: the figures, and only the health summary to ask for", () => {
  const b = academyBrief(detail({}), now);
  assert.equal(b.healthy, true);
  assert.deepEqual(
    b.facts.map((f) => f.kind),
    ["athletes", "aiCredits", "texts"],
  );
  assert.deepEqual(b.actions, [{ kind: "health" }]);
});

test("credits and texts near their allowance: a note about credits first, health last", () => {
  const b = academyBrief(
    detail({
      usageCounters: {
        aiCredits: {
          tokenPriced: true,
          used: 1_860,
          allowance: 2_000,
          remaining: 140,
          resetsAt: "2026-12-01T00:00:00.000Z",
        },
        texts: { used: 86, limit: 100, ownAccount: false, resetsAt: "2026-12-01T00:00:00.000Z" },
      },
    }),
    now,
  );
  assert.equal(b.healthy, false);
  assert.equal(b.facts.find((f) => f.kind === "aiCredits")?.kind, "aiCredits");
  assert.deepEqual(b.actions, [{ kind: "draftNote", topic: "credits" }, { kind: "health" }]);
});

test("a failed payment comes first and opens the payments tab", () => {
  const b = academyBrief(
    detail({ subscription: { lastPaymentFailedAt: "2026-11-29T08:00:00.000Z" } }),
    now,
  );
  assert.equal(b.healthy, false);
  assert.deepEqual(b.actions, [
    { kind: "draftNote", topic: "payment" },
    { kind: "openTab", tab: "payments" },
    { kind: "health" },
  ]);
});

test("a trial ending within a week is named; one ending later is not", () => {
  const soon = academyBrief(
    detail({
      tenant: { planStatus: "trialing", trialEndsAt: "2026-12-04T00:00:00.000Z" },
      subscription: null,
    }),
    now,
  );
  assert.ok(soon.facts.some((f) => f.kind === "trialEnds"));
  assert.deepEqual(soon.actions[0], { kind: "draftNote", topic: "trial" });
  assert.deepEqual(soon.actions[1], { kind: "openTab", tab: "subscription" });
  const later = academyBrief(
    detail({
      tenant: { planStatus: "trialing", trialEndsAt: "2026-12-20T00:00:00.000Z" },
      subscription: null,
    }),
    now,
  );
  assert.ok(!later.facts.some((f) => f.kind === "trialEnds"));
});

test("an own SMS account and an unlimited allowance give no tile line to worry about", () => {
  const b = academyBrief(
    detail({
      usageCounters: {
        aiCredits: {
          tokenPriced: true,
          used: 9_999,
          allowance: null,
          remaining: null,
          resetsAt: "2026-12-01T00:00:00.000Z",
        },
        texts: { used: 0, limit: null, ownAccount: true, resetsAt: "2026-12-01T00:00:00.000Z" },
      },
    }),
    now,
  );
  assert.deepEqual(
    b.facts.map((f) => f.kind),
    ["athletes"],
  );
  assert.equal(b.healthy, true);
});

test("a held price is a fact, not a worry, and points to the subscription tab", () => {
  const b = academyBrief(
    detail({
      billing: {
        configured: true,
        price: {
          amountMinor: 79_900,
          currency: "AED",
          interval: "month",
          heldListMinor: 109_900,
          heldUntil: "2027-11-15",
        },
        card: null,
        invoices: [],
      },
    }),
    now,
  );
  const held = b.facts.find((f) => f.kind === "priceHeld");
  assert.ok(held && !needsLook(held));
  assert.equal(b.healthy, true);
  assert.deepEqual(b.actions, [{ kind: "openTab", tab: "subscription" }, { kind: "health" }]);
});

test("no safeguarding lead and figures that could not be read", () => {
  const b = academyBrief(
    detail({
      tenant: {
        noSafeguardingLead: true,
        usage: { branches: null, athletes: null, staffLogins: null },
      },
      usageCounters: { aiCredits: null, texts: null },
    }),
    now,
  );
  assert.deepEqual(
    b.facts.map((f) => f.kind),
    ["noSafeguardingLead"],
  );
  assert.equal(b.healthy, false);
  assert.deepEqual(b.actions, [{ kind: "health" }]);
});
