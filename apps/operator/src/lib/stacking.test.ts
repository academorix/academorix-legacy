import assert from "node:assert/strict";
import { test } from "node:test";

import {
  daysLeft,
  exceptionDays,
  exceptionFormProblem,
  exceptionNoticeKey,
  exceptionRequestDays,
  exceptionResultOf,
  stackingState,
  verdictKey,
  type StackingInput,
  type StackingOfferInput,
} from "./stacking.ts";

const business: StackingOfferInput = {
  plan: "business",
  addOns: ["white_label"],
  stackedMonthlyMinor: 29_900,
  gapMonthlyMinor: 50_000,
  planMonthlyMinor: 99_900,
  passesGap: false,
  currency: "AED",
};
const enterprise: StackingOfferInput = {
  ...business,
  plan: "enterprise",
  addOns: ["white_label", "live_streaming"],
  stackedMonthlyMinor: 129_900,
  gapMonthlyMinor: 100_000,
  planMonthlyMinor: 149_900,
  passesGap: true,
};
const base: StackingInput = { plan: "pro", offer: null, offers: [], exception: null };
const reason = "Sales call on 29 Nov: moving to Business";

test("stackingState: unavailable, nothing to compare, or the comparison with every plan", () => {
  assert.deepEqual(stackingState(null), { kind: "unavailable" });
  assert.deepEqual(stackingState(base), { kind: "none" });
  const both = stackingState({ ...base, offer: enterprise, offers: [business, enterprise] });
  assert.equal(both.kind, "compare");
  if (both.kind === "compare") {
    // The server's pick leads (the better deal), every plan stays in the table, cheapest first.
    assert.equal(both.offer.plan, "enterprise");
    assert.deepEqual(
      both.offers.map((o) => o.plan),
      ["business", "enterprise"],
    );
  }
  // An answer with offers but no pick still shows the cheapest one.
  const noPick = stackingState({ ...base, offers: [business] });
  assert.equal(noPick.kind === "compare" ? noPick.offer.plan : null, "business");
  // A pick without the list shows the pick alone.
  const pickOnly = stackingState({ ...base, offer: business });
  assert.equal(pickOnly.kind === "compare" ? pickOnly.offers.length : 0, 1);
});

test("verdictKey: the better deal is upgrading only when the add-ons cost at least the step up", () => {
  assert.equal(verdictKey(business), "ops.detail.stacking.verdict.addOns");
  assert.equal(verdictKey(enterprise), "ops.detail.stacking.verdict.upgrade");
});

test("daysLeft: whole days, a part day counts, never below zero", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  assert.equal(daysLeft("2026-12-29T12:00:00Z", now), 30);
  assert.equal(daysLeft("2026-11-29T13:00:00Z", now), 1);
  assert.equal(daysLeft("2026-11-28T12:00:00Z", now), 0);
  assert.equal(daysLeft("not a date", now), 0);
});

test("exceptionDays: a whole number of 1 to the most days", () => {
  assert.equal(exceptionDays("30", 365), 30);
  assert.equal(exceptionDays(" 365 ", 365), 365);
  for (const d of ["0", "366", "2.5", "-3", "", "abc", "1e2"])
    assert.equal(exceptionDays(d, 365), null);
});

test("exceptionFormProblem: setting needs the days, both need a reason within the rule", () => {
  assert.equal(exceptionFormProblem({ mode: "set", days: "30", reason }, 365), null);
  assert.equal(exceptionFormProblem({ mode: "set", days: "400", reason }, 365), "days");
  assert.equal(exceptionFormProblem({ mode: "set", days: "30", reason: "short" }, 365), "reason");
  // Clearing ignores the days field.
  assert.equal(exceptionFormProblem({ mode: "clear", days: "", reason }, 365), null);
  assert.equal(exceptionFormProblem({ mode: "clear", days: "", reason: " " }, 365), "reason");
  // The platform's live rule decides the reason's length.
  assert.equal(
    exceptionFormProblem({ mode: "clear", days: "", reason: "twelve chars" }, 365, {
      min: 20,
      max: 500,
    }),
    "reason",
  );
});

test("exceptionRequestDays: the days for a set, null for a clear", () => {
  assert.equal(exceptionRequestDays({ mode: "set", days: "45", reason }, 365), 45);
  assert.equal(exceptionRequestDays({ mode: "clear", days: "45", reason }, 365), null);
});

test("exceptionResultOf + exceptionNoticeKey: name what the call did", () => {
  const set = exceptionResultOf({
    exception: { endsAt: "2026-12-29T12:00:00Z", reason, setAt: "x", setByName: "Sam" },
    changed: true,
  });
  assert.deepEqual(set, { exception: { endsAt: "2026-12-29T12:00:00Z" }, changed: true });
  assert.equal(set && exceptionNoticeKey(set), "ops.detail.stacking.notice.set");
  const cleared = exceptionResultOf({ exception: null, changed: true });
  assert.equal(cleared && exceptionNoticeKey(cleared), "ops.detail.stacking.notice.cleared");
  const none = exceptionResultOf({ exception: null, changed: false });
  assert.equal(none && exceptionNoticeKey(none), "ops.detail.stacking.notice.noneToClear");
  for (const bad of [null, undefined, "x", {}, { changed: "yes" }, { changed: true, exception: 3 }])
    assert.equal(exceptionResultOf(bad), null);
});
