import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  changeDirection,
  downgradeStops,
  effectiveFrom,
  feePercent,
  hasBlockingStop,
  storageGb,
  type PlanCapacity,
} from "../plan-change-model.ts";

const ORDER = ["starter", "pro", "business", "enterprise"];
const pro: PlanCapacity = {
  athletes: 200,
  branches: 3,
  staffLogins: 15,
  aiCreditsPerMonth: 300,
  storageBytes: 100 * 1024 ** 3,
  payFeeBps: 120,
  features: ["academyBranding", "customDomains"],
};
const starter: PlanCapacity = {
  athletes: 50,
  branches: 1,
  staffLogins: 5,
  aiCreditsPerMonth: 100,
  storageBytes: 20 * 1024 ** 3,
  payFeeBps: 150,
  features: ["academyBranding"],
};

describe("change direction", () => {
  it("judges by cheapest first", () => {
    assert.equal(changeDirection(ORDER, null, "pro"), "new");
    assert.equal(changeDirection(ORDER, "starter", "pro"), "upgrade");
    assert.equal(changeDirection(ORDER, "pro", "starter"), "downgrade");
    assert.equal(changeDirection(ORDER, "pro", "pro"), "same");
  });
});

describe("downgrade stops", () => {
  it("lists what shrinks, and what blocks", () => {
    const stops = downgradeStops(pro, starter, { athletes: 80, branches: 2, staffLogins: 4 });
    const kinds = stops.map((s) => s.kind);
    assert.deepEqual(kinds, [
      "athletes",
      "branches",
      "staffLogins",
      "aiCredits",
      "storage",
      "feature",
    ]);
    assert.equal(stops[0]?.over, 30);
    assert.equal(stops[0]?.blocking, false);
    assert.equal(stops[1]?.over, 1);
    assert.equal(hasBlockingStop(stops), true);
    assert.equal(stops[5]?.feature, "customDomains");
  });
  it("lists nothing for a move up and treats unlimited as the most room", () => {
    assert.deepEqual(
      downgradeStops(starter, pro, { athletes: 1, branches: 1, staffLogins: 1 }),
      [],
    );
    const unlimited = { ...pro, branches: null };
    assert.equal(
      downgradeStops(unlimited, pro, { athletes: null, branches: null, staffLogins: null })[0]
        ?.kind,
      "branches",
    );
  });
  it("does not guess an overage when the server does not count usage", () => {
    const s = downgradeStops(pro, starter, { athletes: null, branches: null, staffLogins: null });
    assert.equal(hasBlockingStop(s), false);
  });
});

describe("effective from", () => {
  it("names when it starts", () => {
    const base = { trialing: false, trialDaysLeft: null, interval: "month" } as const;
    assert.equal(effectiveFrom({ ...base, live: true }), "now");
    assert.equal(
      effectiveFrom({ ...base, live: false, trialing: true, trialDaysLeft: 9 }),
      "trialEnd",
    );
    assert.equal(
      effectiveFrom({ ...base, live: false, trialing: true, trialDaysLeft: 1 }),
      "monthStart",
    );
    assert.equal(effectiveFrom({ ...base, live: false, interval: "year" }), "today");
  });
});

describe("figures", () => {
  it("rounds storage and fees", () => {
    assert.equal(storageGb(20 * 1024 ** 3), 20);
    assert.equal(storageGb(null), null);
    assert.equal(feePercent(150), "1.5");
  });
});
