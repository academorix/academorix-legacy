import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  addDays,
  changedPolicyFields,
  discountSentences,
  freezeIssues,
  freezeReview,
  hasOtherEligibility,
  inclusiveDays,
  laterVersionFrom,
  offerSentence,
  policySentences,
  priceChange,
  usedInFreezeYear,
  type DiscountLike,
  type PolicyLike,
} from "../finance-r163-model";

const rules = { minDays: 7, maxDays: 30, maxDaysPerYear: 60, noticeDays: 3 };

describe("freeze dates", () => {
  it("counts both ends", () => {
    assert.equal(inclusiveDays("2026-11-17", "2026-11-17"), 1);
    assert.equal(inclusiveDays("2026-11-17", "2026-11-30"), 14);
    assert.equal(inclusiveDays("2026-11-30", "2026-11-17"), 0);
    assert.equal(inclusiveDays("", "2026-11-17"), 0);
  });
  it("adds days across a month end", () => {
    assert.equal(addDays("2026-11-28", 5), "2026-12-03");
    assert.equal(addDays("not-a-date", 5), "");
    assert.equal(
      freezeReview({ from: "2026-11-01", until: "2026-11-03" }, "garbage").renewsOn,
      null,
    );
  });
  it("moves the renewal by the days frozen", () => {
    const r = freezeReview({ from: "2026-11-20", until: "2026-11-26" }, "2026-12-01");
    assert.deepEqual(r, { days: 7, resumesOn: "2026-11-27", renewsOn: "2026-12-08" });
    assert.equal(freezeReview({ from: "2026-11-20", until: "2026-11-26" }, null).renewsOn, null);
  });
});

describe("freezeIssues", () => {
  const today = "2026-11-17";
  it("is quiet when the dates fit the rules", () => {
    assert.deepEqual(freezeIssues(rules, { from: "2026-11-25", until: "2026-12-05", today }), []);
  });
  it("names each rule that is broken", () => {
    const keys = freezeIssues(rules, { from: "2026-11-17", until: "2026-11-18", today }).map(
      (s) => s.key,
    );
    assert.deepEqual(keys, [
      "console.finance.r163.freeze.issue.min",
      "console.finance.r163.freeze.issue.notice",
    ]);
  });
  it("flags a freeze longer than the yearly limit", () => {
    const keys = freezeIssues(rules, { from: "2026-12-01", until: "2027-03-01", today }).map(
      (s) => s.key,
    );
    assert.ok(keys.includes("console.finance.r163.freeze.issue.max"));
    assert.ok(keys.includes("console.finance.r163.freeze.issue.year"));
  });
  it("says nothing without rules", () => {
    assert.deepEqual(freezeIssues(null, { from: "a", until: "b", today }), []);
  });
  it("counts the days already used this year against the yearly limit (ACA-671)", () => {
    // 11 days fits the 60-day year on its own; with 55 used, 5 are left.
    const pick = { from: "2026-11-25", until: "2026-12-05", today };
    assert.deepEqual(freezeIssues(rules, pick, { year: 2026, days: 55 }), [
      { key: "console.finance.r163.freeze.issue.yearLeft", params: { left: 5, days: 60 } },
    ]);
    assert.deepEqual(freezeIssues(rules, pick, { year: 2026, days: 49 }), []);
    // More used than allowed: nothing left, never a negative number.
    assert.deepEqual(freezeIssues(rules, pick, { year: 2026, days: 70 })[0]?.params, {
      left: 0,
      days: 60,
    });
  });
  it("only uses the days counted for the year the freeze starts in", () => {
    const pick = { from: "2027-01-10", until: "2027-01-20", today };
    assert.deepEqual(freezeIssues(rules, pick, { year: 2026, days: 55 }), []);
    assert.equal(usedInFreezeYear("2027-01-10", { year: 2026, days: 55 }), null);
    assert.equal(usedInFreezeYear("2026-12-10", { year: 2026, days: 55 }), 55);
    assert.equal(usedInFreezeYear("2026-12-10", null), null);
    assert.equal(usedInFreezeYear("", { year: 2026, days: 1 }), null);
  });
});

describe("offers and prices", () => {
  it("words a plan, a pack and a pay-as-you-go rate", () => {
    assert.equal(
      offerSentence("plan", { sessionsPerCycle: 8 }).key,
      "console.finance.r163.offer.planCycle",
    );
    assert.equal(offerSentence("plan", null).key, "console.finance.r163.offer.planNotStated");
    assert.equal(
      offerSentence("pack", { credits: 10 }).key,
      "console.finance.r163.offer.packNotStated",
    );
    assert.deepEqual(offerSentence("pack", { credits: 10, validityDays: 90 }).params, {
      credits: 10,
      days: 90,
    });
    assert.equal(offerSentence("payg", null).key, "console.finance.r163.offer.payg");
  });
  it("compares a new price with today's", () => {
    assert.equal(priceChange(null, 100), null);
    assert.deepEqual(priceChange(1000, 1200), { direction: "up", deltaMinor: 200 });
    assert.deepEqual(priceChange(1000, 900), { direction: "down", deltaMinor: -100 });
    assert.equal(priceChange(1000, 1000)?.direction, "same");
  });
});

const policy: PolicyLike = {
  cancelWindowHours: 12,
  lateCancel: "forfeit",
  noShow: "forfeit",
  excused: "release",
  excusedMakeUp: true,
  academyCancel: "make_up",
  holdMinutes: 15,
  creditExpiryDays: 90,
  parentOverride: false,
  extrasMode: "review",
  paygUnpaid: "block",
  paygMode: "online",
};

describe("policySentences", () => {
  it("gives one sentence per rule", () => {
    const s = policySentences(policy);
    assert.equal(s.length, 13);
    assert.deepEqual(s[0], {
      key: "console.finance.r163.policy.cancel.window",
      params: { hours: 12 },
    });
    assert.equal(s[1]?.key, "console.finance.r163.policy.late.forfeit");
    assert.equal(s[5]?.key, "console.finance.r163.policy.academy.make_up");
  });
  it("says what an academy cancel does to pay-as-you-go money once, whatever the option (CN-22a)", () => {
    for (const academyCancel of ["release", "make_up", "refund"] as const) {
      const s = policySentences({ ...policy, academyCancel });
      assert.equal(s[6]?.key, "console.finance.r163.policy.academy.payg");
      assert.equal(s.filter((l) => l.key === "console.finance.r163.policy.academy.payg").length, 1);
    }
  });
  it("never claims more than the server does: no 'always', the wallet named (ACA-1102)", () => {
    // settlePaygOnCancel: only a booking still live; paid money to the wallet, an unpaid invoice
    // cancelled; a ZATCA invoice's open balance is a finance alert staff settle.
    const en = JSON.parse(
      readFileSync(
        new URL(
          "../../../../../../../../packages/figentra/i18n/assets/lang/en.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as Record<string, string>;
    for (const k of [
      "console.finance.r163.policy.academy.payg",
      "console.policies.field.academyCancelHint",
    ]) {
      assert.doesNotMatch(en[k] ?? "", /always/i, k);
      assert.match(en[k] ?? "", /wallet/, k);
      assert.match(en[k] ?? "", /still live/, k);
    }
    assert.match(en["console.policies.field.academyCancelHint"] ?? "", /ZATCA/);
    for (const lang of ["ar", "ru"]) {
      const c = JSON.parse(
        readFileSync(
          new URL(
            `../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`,
            import.meta.url,
          ),
          "utf8",
        ),
      ) as Record<string, string>;
      assert.ok(c["console.policies.field.academyCancelHint"]?.trim(), lang);
    }
  });
  it("treats a zero window as cancel any time", () => {
    assert.equal(
      policySentences({ ...policy, cancelWindowHours: 0 })[0]?.key,
      "console.finance.r163.policy.cancel.anytime",
    );
  });
  it("lists what a new version changes", () => {
    assert.deepEqual(
      changedPolicyFields(policy, { ...policy, noShow: "release", holdMinutes: 20 }),
      ["noShow", "holdMinutes"],
    );
  });
});

describe("discountSentences", () => {
  const f = {
    value: "10%",
    targets: "memberships",
    money: (n: number) => `AED ${n / 100}`,
    date: (d: string) => d,
  };
  const d: DiscountLike = {
    kind: "percent",
    value: 1000,
    appliesTo: ["membership"],
    code: "SUMMER",
    validFrom: null,
    validUntil: "2026-12-31",
    maxRedemptions: 50,
    redemptions: 4,
    perPayerLimit: 1,
    minSubtotalMinor: 20000,
    stacksWithSibling: false,
    active: true,
    moreRules: false,
  };
  it("words every rule the record sets", () => {
    const keys = discountSentences(d, f).map((s) =>
      s.key.replace("console.finance.r163.promo.", ""),
    );
    assert.deepEqual(keys, [
      "what",
      "code.has",
      "valid.until",
      "limit.max",
      "perPayer",
      "minSpend",
      "eligible.anyone",
      "stack.larger",
    ]);
  });
  it("names the weekday limit and says more rules apply when the offer has other limits (X9)", () => {
    const s = discountSentences(
      { ...d, weekdays: [6, 1], moreRules: true },
      { ...f, weekday: (n) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][n]! },
    );
    const days = s.find((x) => x.key.endsWith("promo.weekdays"));
    assert.equal(days?.params?.days, "Mon, Sat");
    assert.ok(s.some((x) => x.key.endsWith("promo.moreRules")));
    assert.ok(!s.some((x) => x.key.endsWith("promo.eligible.anyone")));
  });
  it("never says 'anyone' when the eligibility is unknown (ACA-1073)", () => {
    for (const moreRules of [undefined, null]) {
      const s = discountSentences({ ...d, moreRules }, f);
      assert.ok(!s.some((x) => x.key.endsWith("promo.eligible.anyone")));
      assert.ok(!s.some((x) => x.key.endsWith("promo.moreRules")));
    }
  });
  it("hasOtherEligibility: any limit beyond the weekdays counts", () => {
    const none = {
      kinds: [],
      scopePaths: [],
      minAge: null,
      maxAge: null,
      resourceIds: [],
      coachIds: [],
    };
    assert.equal(hasOtherEligibility(none), false);
    assert.equal(hasOtherEligibility(null), null);
    assert.equal(hasOtherEligibility(undefined), null);
    assert.equal(hasOtherEligibility({ ...none, minAge: 8 }), true);
    assert.equal(hasOtherEligibility({ ...none, scopePaths: ["elite.u12"] }), true);
  });
  it("says so when it is off or has no code and no limits", () => {
    const keys = discountSentences(
      {
        ...d,
        code: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        stacksWithSibling: true,
        active: false,
        moreRules: false,
      },
      f,
    ).map((s) => s.key.replace("console.finance.r163.promo.", ""));
    assert.deepEqual(keys, [
      "what",
      "code.none",
      "valid.always",
      "limit.none",
      "eligible.anyone",
      "stack.adds",
      "off",
    ]);
  });
});

describe("a later scheduled version", () => {
  const v = (effectiveFrom: string, archivedAt: string | null = null) => ({
    effectiveFrom,
    archivedAt,
  });
  it("finds the first version after the from-date", () => {
    assert.equal(
      laterVersionFrom([v("2027-03-01"), v("2027-02-01")], "2027-01-01", ""),
      "2027-02-01",
    );
  });
  it("ignores earlier, same-day and archived versions", () => {
    assert.equal(
      laterVersionFrom([v("2026-12-01"), v("2027-01-01"), v("2027-02-01", "x")], "2027-01-01", ""),
      null,
    );
  });
  it("ignores versions at or after the new version's own end", () => {
    assert.equal(laterVersionFrom([v("2027-03-01")], "2027-01-01", "2027-03-01"), null);
    assert.equal(laterVersionFrom([v("2027-02-01")], "2027-01-01", "2027-03-01"), "2027-02-01");
  });
  it("says nothing without a from-date or a list", () => {
    assert.equal(laterVersionFrom([v("2027-02-01")], "", ""), null);
    assert.equal(laterVersionFrom([], "2027-01-01", ""), null);
  });
});
