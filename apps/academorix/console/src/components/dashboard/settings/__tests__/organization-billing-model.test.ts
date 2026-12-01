import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  billingView,
  invoiceViews,
  quoteView,
  usageMeters,
  WARN_AT,
  type BillingAnswer,
} from "../organization-billing-model.ts";

const answer = (over: Partial<BillingAnswer> = {}): BillingAnswer => ({
  plan: "business",
  name: "Business",
  interval: "month",
  currency: "AED",
  limits: { academies: 3, branches: 5, activeAthletes: 750, staffSeats: null },
  usage: { academies: 3, branches: 4, activeAthletes: 616, staffSeats: 23, partial: false },
  addOnSeats: { academy: 0, branch: 0 },
  nextAddOn: {
    academy: { seats: 1, periodMinor: 19_900, allowed: true },
    branch: { seats: 0, periodMinor: 0, allowed: true },
  },
  invoices: [
    {
      billingEntityId: "ent_riyadh",
      lines: [
        {
          kind: "academy",
          tenantId: "ten_r",
          scopeId: null,
          label: "Elite Sports Riyadh",
          addOn: false,
          amountMinor: 0,
        },
        {
          kind: "branch",
          tenantId: "ten_r",
          scopeId: "scp_hub",
          label: "Riyadh Sports Hub",
          addOn: true,
          amountMinor: 9_900,
        },
      ],
      totalMinor: 9_900,
    },
    {
      billingEntityId: null,
      lines: [
        {
          kind: "plan",
          tenantId: null,
          scopeId: null,
          label: "Business",
          addOn: false,
          amountMinor: 109_900,
        },
        {
          kind: "academy",
          tenantId: "ten_a",
          scopeId: null,
          label: "Elite Sports Academy",
          addOn: false,
          amountMinor: 0,
        },
        {
          kind: "branch",
          tenantId: "ten_a",
          scopeId: "scp_dt",
          label: "Downtown",
          addOn: false,
          amountMinor: 0,
        },
        {
          kind: "branch",
          tenantId: "ten_a",
          scopeId: "scp_ma",
          label: "Marina",
          addOn: false,
          amountMinor: 0,
        },
      ],
      totalMinor: 109_900,
    },
  ],
  ...over,
});

describe("usage meters", () => {
  test("one meter per limit, in the board's order", () => {
    assert.deepEqual(
      usageMeters(answer()).map((m) => m.kind),
      ["academies", "branches", "activeAthletes", "staffSeats"],
    );
  });

  test("whole percent of the limit, warned from 80 % up to a full allowance", () => {
    const [academies, branches, athletes] = usageMeters(answer());
    assert.deepEqual(academies, {
      kind: "academies",
      used: 3,
      limit: 3,
      percent: 100,
      tone: "warning",
    });
    assert.equal(branches?.percent, 80);
    assert.equal(branches?.tone, "warning");
    assert.equal(athletes?.percent, 82);
    assert.equal(athletes?.tone, "warning");
    assert.equal(WARN_AT, 0.8);
  });

  test("below 80 % is fine; past the limit is danger and keeps counting", () => {
    const m = usageMeters(
      answer({
        usage: { academies: 1, branches: 7, activeAthletes: 0, staffSeats: 2, partial: false },
      }),
    );
    assert.equal(m[0]?.tone, "ok");
    assert.equal(m[0]?.percent, 33);
    assert.equal(m[1]?.percent, 140);
    assert.equal(m[1]?.tone, "danger");
  });

  test("no limit: no percent, never a warning", () => {
    const staff = usageMeters(answer())[3];
    assert.deepEqual(staff, {
      kind: "staffSeats",
      used: 23,
      limit: null,
      percent: null,
      tone: "ok",
    });
    for (const m of usageMeters(answer({ limits: null }))) {
      assert.equal(m.limit, null);
      assert.equal(m.tone, "ok");
    }
  });

  test("a zero allowance in use is full, an unused one is fine", () => {
    const zero = { academies: 0, branches: 0, activeAthletes: 0, staffSeats: 0 };
    const used = usageMeters(
      answer({
        limits: zero,
        usage: { academies: 1, branches: 0, activeAthletes: 0, staffSeats: 0, partial: false },
      }),
    );
    assert.equal(used[0]?.tone, "warning");
    assert.equal(used[0]?.percent, 100);
    assert.equal(used[1]?.tone, "ok");
    assert.equal(used[1]?.percent, 0);
  });
});

describe("the quote before one more academy or branch", () => {
  test("inside the allowance, an add-on with its price, or not sold", () => {
    assert.deepEqual(quoteView({ seats: 0, periodMinor: 0, allowed: true }), {
      kind: "included",
    });
    assert.deepEqual(quoteView({ seats: 1, periodMinor: 19_900, allowed: true }), {
      kind: "addOn",
      seats: 1,
      periodMinor: 19_900,
    });
    assert.deepEqual(quoteView({ seats: 1, periodMinor: 0, allowed: false }), {
      kind: "notSold",
    });
  });
});

describe("the next period's invoices", () => {
  test("the organization's invoice comes first, then each academy's own entity", () => {
    const v = invoiceViews(answer().invoices);
    assert.deepEqual(
      v.map((i) => [i.kind, i.billingEntityId]),
      [
        ["organization", null],
        ["entity", "ent_riyadh"],
      ],
    );
  });

  test("totals are the server's own; add-on seats are shown apart", () => {
    const [org, riyadh] = invoiceViews(answer().invoices);
    assert.equal(org?.totalMinor, 109_900);
    assert.equal(org?.addOnMinor, 0);
    assert.equal(riyadh?.totalMinor, 9_900);
    assert.equal(riyadh?.addOnMinor, 9_900);
    // A server total that differs from the lines is kept, never re-added here.
    const own = answer().invoices.find((i) => i.billingEntityId === null);
    assert.ok(own);
    const [kept] = invoiceViews([{ ...own, totalMinor: 1 }]);
    assert.equal(kept?.totalMinor, 1);
  });

  test("each invoice names its academies once, in line order, and keeps every line", () => {
    const [org, riyadh] = invoiceViews(answer().invoices);
    assert.deepEqual(org?.academyNames, ["Elite Sports Academy"]);
    assert.deepEqual(riyadh?.academyNames, ["Elite Sports Riyadh"]);
    assert.deepEqual(
      org?.lines.map((l) => [l.kind, l.label]),
      [
        ["plan", "Business"],
        ["academy", "Elite Sports Academy"],
        ["branch", "Downtown"],
        ["branch", "Marina"],
      ],
    );
    assert.equal(new Set(org?.lines.map((l) => l.id)).size, org?.lines.length);
  });

  test("no invoices, no rows", () => {
    assert.deepEqual(invoiceViews([]), []);
  });
});

describe("the whole page", () => {
  test("a plan record: meters, quotes, invoices and seats from the answer", () => {
    const v = billingView(answer({ addOnSeats: { academy: 0, branch: 1 } }));
    assert.equal(v.custom, false);
    assert.equal(v.planName, "Business");
    assert.equal(v.currency, "AED");
    assert.equal(v.interval, "month");
    assert.deepEqual(v.addOnSeats, { academy: 0, branch: 1 });
    assert.equal(v.quotes.academy.kind, "addOn");
    assert.equal(v.quotes.branch.kind, "included");
    assert.equal(v.invoices.length, 2);
    assert.equal(v.partial, false);
  });

  test("no plan record is a custom plan: no limits, no preview", () => {
    const v = billingView(
      answer({
        plan: null,
        name: "Custom",
        limits: null,
        invoices: [],
        nextAddOn: {
          academy: { seats: 0, periodMinor: 0, allowed: true },
          branch: { seats: 0, periodMinor: 0, allowed: true },
        },
      }),
    );
    assert.equal(v.custom, true);
    assert.ok(v.meters.every((m) => m.limit === null));
    assert.deepEqual(v.invoices, []);
  });

  test("an academy whose counts were unavailable marks the figures partial", () => {
    const v = billingView(
      answer({
        usage: { academies: 3, branches: 4, activeAthletes: 400, staffSeats: 9, partial: true },
      }),
    );
    assert.equal(v.partial, true);
  });
});
