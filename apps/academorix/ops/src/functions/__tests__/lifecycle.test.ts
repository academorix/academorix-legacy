import assert from "node:assert/strict";
import { test } from "node:test";

import {
  accountActions,
  billingOf,
  lifecycleOf,
  liveLine,
  matchesStates,
  stateCounts,
  subscriptionsByTenant,
} from "../lifecycle.function.ts";

test("lifecycle: suspension and closure win, then the live flag", () => {
  assert.equal(lifecycleOf({ status: "suspended", live: true }), "suspended");
  assert.equal(lifecycleOf({ status: "closing", live: true }), "closing");
  assert.equal(lifecycleOf({ status: "erasing", live: null }), "closing");
  assert.equal(lifecycleOf({ status: "active", live: false }), "setup");
  assert.equal(lifecycleOf({ status: "setup", live: null }), "setup");
  assert.equal(lifecycleOf({ status: "active", live: true }), "live");
  assert.equal(lifecycleOf({ status: "active", live: null }), "unknown");
});

test("owner finding 2026-11-11: a trial academy marked live reads Live + Trial, not just Trial", () => {
  const oryx = { status: "active", live: true, planStatus: "trialing" };
  assert.equal(lifecycleOf(oryx), "live");
  assert.equal(billingOf(oryx, null), "trial");
  // The Active (billing) filter does not list it; the Live (lifecycle) filter does.
  assert.equal(matchesStates(oryx, null, { lifecycle: "live", billing: "all" }), true);
  assert.equal(matchesStates(oryx, null, { lifecycle: "all", billing: "active" }), false);
  assert.equal(matchesStates(oryx, null, { lifecycle: "live", billing: "trial" }), true);
  assert.equal(matchesStates(oryx, null, { lifecycle: "setup", billing: "trial" }), false);
});

test("billing: unpaid wins, then read-only, then cancelling, then the plan status", () => {
  const sub = (billingStatus: string | null, cancelAtPeriodEnd = false) => ({
    billingStatus,
    cancelAtPeriodEnd,
  });
  assert.equal(billingOf({ planStatus: "active" }, sub("past_due", true)), "pastDue");
  assert.equal(billingOf({ planStatus: "active" }, sub("unpaid")), "pastDue");
  assert.equal(billingOf({ planStatus: "read_only" }, sub("canceled", true)), "readOnly");
  assert.equal(billingOf({ planStatus: "active" }, sub("active", true)), "cancelling");
  assert.equal(billingOf({ planStatus: "trialing" }, sub("trialing")), "trial");
  assert.equal(billingOf({ planStatus: "active" }, sub("active")), "active");
  assert.equal(billingOf({ planStatus: "active" }, null), "active");
  assert.equal(billingOf({ planStatus: null }, null), "none");
});

test("counts per lifecycle and per billing add up to every academy, independently", () => {
  const tenants = [
    { id: "a", status: "active", live: true, planStatus: "active" },
    { id: "b", status: "active", live: true, planStatus: "trialing" },
    { id: "c", status: "active", live: false, planStatus: "trialing" },
    { id: "d", status: "suspended", live: true, planStatus: "active" },
    { id: "e", status: "closing", live: true, planStatus: "read_only" },
    { id: "f", status: "active", live: null, planStatus: null },
  ];
  const subs = subscriptionsByTenant([
    { tenantId: "d", billingStatus: "past_due", cancelAtPeriodEnd: false },
  ]);
  const { lifecycle, billing } = stateCounts(tenants, subs);
  assert.deepEqual(lifecycle, { setup: 1, live: 2, suspended: 1, closing: 1, unknown: 1 });
  assert.deepEqual(billing, {
    trial: 2,
    active: 1,
    pastDue: 1,
    readOnly: 1,
    cancelling: 0,
    none: 1,
  });
});

test("account actions: only what the server accepts", () => {
  const trial = { status: "active", live: false, planStatus: "trialing" };
  assert.deepEqual(accountActions(trial, null), {
    trial: true,
    plan: true,
    credit: false,
    coupon: true,
    markLive: true,
    suspend: true,
    reinstate: false,
  });
  // Live: Mark live is gone (the page shows "Live since" instead); there is no way back here.
  assert.equal(accountActions({ ...trial, live: true }, null).markLive, false);
  // Unknown live state on an active academy: offered (the server answers "already live").
  assert.equal(accountActions({ ...trial, live: null }, null).markLive, true);
  // Suspended: reinstate only, no Mark live.
  const held = accountActions({ ...trial, status: "suspended" }, null);
  assert.deepEqual([held.suspend, held.reinstate, held.markLive], [false, true, false]);
  // Paying by subscription: Stripe owns the plan and its dates; a credit needs the customer.
  const paying = accountActions(
    { status: "active", live: true, planStatus: "active" },
    { billingStatus: "past_due", currency: "AED" },
  );
  assert.deepEqual([paying.trial, paying.plan, paying.credit], [false, false, true]);
  // No plan record (provisioned): a plan can be set, a trial cannot be extended.
  const provisioned = accountActions({ status: "active", live: true, planStatus: null }, null);
  assert.deepEqual([provisioned.trial, provisioned.plan], [false, true]);
  // A cancelled subscription no longer owns the plan.
  const ended = accountActions(
    { status: "active", live: true, planStatus: "read_only" },
    { billingStatus: "canceled", currency: "AED" },
  );
  assert.deepEqual([ended.trial, ended.plan], [true, true]);
});

test("the live line names the operator who marked it, or says it was not marked from ops", () => {
  const at = "2026-11-11T08:00:00.000Z";
  assert.deepEqual(liveLine({ liveAt: at }, { operatorName: "Sam Support", at }), {
    kind: "marked",
    at,
    by: "Sam Support",
    markedAt: at,
  });
  assert.deepEqual(liveLine({ liveAt: at }, null), { kind: "notMarked", at });
});
