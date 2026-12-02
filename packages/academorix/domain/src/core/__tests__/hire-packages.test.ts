import { describe, expect, it } from "vitest";

import {
  approvalProblem,
  HIRE_DEPOSIT_LINE,
  includedLineKey,
  packageDeposit,
  packageEnd,
  packageLineKey,
  packageQuoteLines,
  paidMatches,
  payLinkInvoiceLines,
  payLinkOpen,
  payLinkProblem,
  validatePackage,
  withdrawProblem,
  type HirePackageFields,
} from "../facilities/hire-packages";
import {
  extraQuoteLine,
  hireQuoteLines,
  quoteTotals,
  type HireExtra,
  type QuoteStatus,
} from "../facilities/hire-quotes";
import type { FacilityPricing } from "../facilities/pricing";

/* ACA-1498 (LV12): the pure rules of an events and parties package and its sale. Integer minor units only. */

const LIGHTS: HireExtra = {
  id: "fhx_lights",
  name: "Floodlights",
  kind: "lights",
  priceMinor: 6_000,
  unit: "hour",
};
const ROOM: HireExtra = {
  id: "fhx_room",
  name: "Party room",
  kind: "room",
  priceMinor: 25_000,
  unit: "booking",
};

const PARTY: HirePackageFields = {
  name: "Birthday party",
  kind: "party",
  durationMinutes: 120,
  priceMinor: 150_000,
  currency: "AED",
  maxGuests: 20,
  depositMinor: null,
  spaceIds: ["res_pitch1"],
  included: [{ extraId: ROOM.id, count: 1 }],
};

describe("validatePackage", () => {
  it("accepts a well-formed package", () => {
    expect(validatePackage(PARTY)).toBeNull();
    expect(validatePackage({ ...PARTY, kind: "event", depositMinor: 50_000 })).toBeNull();
  });

  it("refuses each bad field with a reason", () => {
    const bad: [Partial<HirePackageFields>, RegExp][] = [
      [{ name: " " }, /name/],
      [{ name: "x".repeat(81) }, /name/],
      [{ kind: "wedding" }, /event or a party/],
      [{ currency: "aed" }, /currency/],
      [{ durationMinutes: 10 }, /quarter hours/],
      [{ durationMinutes: 50 }, /quarter hours/],
      [{ durationMinutes: 24 * 60 + 15 }, /quarter hours/],
      [{ priceMinor: -1 }, /price/],
      [{ priceMinor: 1.5 }, /price/],
      [{ priceMinor: 1_000_000_001 }, /price/],
      [{ maxGuests: 0 }, /guests/],
      [{ maxGuests: 10_001 }, /guests/],
      [{ depositMinor: -5 }, /deposit/],
      [{ spaceIds: [] }, /spaces/],
      [{ spaceIds: ["a", "a"] }, /once/],
      [
        {
          included: [
            { extraId: "x", count: 1 },
            { extraId: "x", count: 2 },
          ],
        },
        /once/,
      ],
      [{ included: [{ extraId: "x", count: 0 }] }, /count/],
      [{ included: [{ extraId: "x", count: 1.5 }] }, /count/],
    ];
    for (const [over, why] of bad) expect(validatePackage({ ...PARTY, ...over })).toMatch(why);
  });

  it("refuses a price or deposit off the card step of a three-decimal currency", () => {
    expect(validatePackage({ ...PARTY, currency: "KWD", priceMinor: 15_005 })).toMatch(/end in 0/);
    expect(
      validatePackage({ ...PARTY, currency: "KWD", priceMinor: 15_000, depositMinor: 1_001 }),
    ).toMatch(/end in 0/);
    expect(validatePackage({ ...PARTY, currency: "KWD", priceMinor: 15_000 })).toBeNull();
  });
});

describe("packageEnd", () => {
  it("adds the package's length", () => {
    expect(packageEnd("2026-12-05T14:00:00.000Z", 120)).toBe("2026-12-05T16:00:00.000Z");
  });
  it("throws on an unreadable start", () => {
    expect(() => packageEnd("soon", 60)).toThrow();
  });
});

describe("packageQuoteLines", () => {
  it("prices the package, shows included extras at 0, and adds extras at the hire's own rule", () => {
    const lines = packageQuoteLines({
      packageId: "fhp_party",
      priceMinor: 150_000,
      durationMinutes: 120,
      currency: "AED",
      included: [{ extra: ROOM, count: 1 }],
      addOns: [{ extra: LIGHTS, count: 2 }],
    });
    expect(lines).toEqual([
      { key: packageLineKey("fhp_party"), quantity: 1, unitMinor: 150_000, amountMinor: 150_000 },
      { key: includedLineKey(ROOM.id), quantity: 1, unitMinor: 0, amountMinor: 0 },
      // two hours of lights, two sets: 6,000 x 2 h x 2 = 24,000, exactly the hire's rule
      extraQuoteLine(LIGHTS, 2, 120, 1),
    ]);
    expect(lines[2]).toMatchObject({ amountMinor: 24_000, quantity: 4 });
  });

  it("the add-on line is the same line a plain hire of the same length gets", () => {
    const pricing: FacilityPricing = {
      currency: "AED",
      hourlyMinor: 10_000,
      peakHourlyMinor: null,
      peak: [],
    };
    const hire = hireQuoteLines({
      pricing,
      start: "2026-12-05T10:00:00.000Z",
      end: "2026-12-05T12:00:00.000Z",
      timeZone: "UTC",
      extras: [{ extra: LIGHTS, count: 3 }],
    });
    const pkg = packageQuoteLines({
      packageId: "p",
      priceMinor: 0,
      durationMinutes: 120,
      currency: "AED",
      included: [],
      addOns: [{ extra: LIGHTS, count: 3 }],
    });
    expect(pkg[1]).toEqual(hire.lines.at(-1));
  });

  it("rounds each add-on once to the card step in a three-decimal currency", () => {
    const odd: HireExtra = { ...LIGHTS, priceMinor: 1_235 };
    const [, line] = packageQuoteLines({
      packageId: "p",
      priceMinor: 10_000,
      durationMinutes: 90,
      currency: "KWD",
      included: [],
      addOns: [{ extra: odd }],
    });
    // 1,235 x 1.5 h = 1,852.5 -> 1,853 -> 1,850 on the step of 10
    expect(line?.amountMinor).toBe(1_850);
  });

  it("refuses a bad count, a fractional price and a price off the step, never rounding them into a charge", () => {
    const base = {
      packageId: "p",
      priceMinor: 10_000,
      durationMinutes: 60,
      currency: "AED",
      included: [],
      addOns: [],
    };
    expect(() => packageQuoteLines({ ...base, addOns: [{ extra: LIGHTS, count: 0 }] })).toThrow();
    expect(() => packageQuoteLines({ ...base, included: [{ extra: ROOM, count: 1.5 }] })).toThrow();
    expect(() => packageQuoteLines({ ...base, priceMinor: 100.5 })).toThrow();
    expect(() => packageQuoteLines({ ...base, currency: "KWD", priceMinor: 10_005 })).toThrow();
  });

  it("the totals of a package quote are the hire's VAT-included totals", () => {
    const lines = packageQuoteLines({
      packageId: "p",
      priceMinor: 150_000,
      durationMinutes: 120,
      currency: "AED",
      included: [{ extra: ROOM, count: 1 }],
      addOns: [{ extra: LIGHTS, count: 1 }],
    });
    const t = quoteTotals({
      vat: { mode: "included", rateBps: 500 },
      currency: "AED",
      lines,
      depositMinor: 30_000,
      payToConfirmBps: 10_000,
    });
    expect(t.totalMinor).toBe(162_000);
    expect(t.netMinor + t.vatMinor).toBe(t.totalMinor);
    expect(t.dueNowMinor).toBe(192_000);
  });
});

describe("packageDeposit", () => {
  it("the package's own deposit first, else the space's", () => {
    const base = { depositsOn: true, minorsTakePart: false };
    expect(
      packageDeposit({ ...base, packageDepositMinor: 50_000, spaceDepositMinor: 30_000 }),
    ).toBe(50_000);
    expect(packageDeposit({ ...base, packageDepositMinor: null, spaceDepositMinor: 30_000 })).toBe(
      30_000,
    );
    expect(packageDeposit({ ...base, packageDepositMinor: 0, spaceDepositMinor: 30_000 })).toBe(0);
    expect(
      packageDeposit({ ...base, packageDepositMinor: null, spaceDepositMinor: undefined }),
    ).toBe(0);
  });

  it("none while deposits are off, and none when anyone under 18 takes part", () => {
    expect(
      packageDeposit({
        depositsOn: false,
        minorsTakePart: false,
        packageDepositMinor: 50_000,
        spaceDepositMinor: 30_000,
      }),
    ).toBe(0);
    expect(
      packageDeposit({
        depositsOn: true,
        minorsTakePart: true,
        packageDepositMinor: 50_000,
        spaceDepositMinor: 30_000,
      }),
    ).toBe(0);
  });
});

describe("approvalProblem: the second-person rule", () => {
  const base: Parameters<typeof approvalProblem>[0] = {
    minorsTakePart: true,
    quoteStatus: "sent",
    state: "quoted",
    approvedBy: null,
    createdBy: "usr_maker",
    approverId: "usr_other",
    inSupportSession: false,
  };

  it("a second manager approves a sent quote with anyone under 18", () => {
    expect(approvalProblem(base)).toBeNull();
    expect(approvalProblem({ ...base, quoteStatus: "viewed" })).toBeNull();
  });

  it("refuses the maker, a support session, a quote that needs none, twice, and a quote not out", () => {
    expect(approvalProblem({ ...base, approverId: "usr_maker" })?.code).toBe(
      "facilities_package_self_approval",
    );
    expect(approvalProblem({ ...base, inSupportSession: true })?.code).toBe(
      "facilities_package_approval_in_support_session",
    );
    expect(approvalProblem({ ...base, minorsTakePart: false })?.code).toBe(
      "facilities_package_approval_not_needed",
    );
    expect(approvalProblem({ ...base, approvedBy: "usr_other" })?.code).toBe(
      "facilities_package_already_approved",
    );
    expect(approvalProblem({ ...base, quoteStatus: "draft" })?.code).toBe(
      "facilities_package_not_approvable",
    );
    expect(approvalProblem({ ...base, state: "awaiting_payment" })?.code).toBe(
      "facilities_package_not_approvable",
    );
  });
});

describe("payLinkProblem", () => {
  const base: Parameters<typeof payLinkProblem>[0] = {
    quoteStatus: "sent",
    validUntil: "2026-12-10T00:00:00.000Z",
    now: "2026-12-01T00:00:00.000Z",
    state: "quoted",
    minorsTakePart: false,
    approvedBy: null,
  };

  it("a sent, open, unpaid quote takes a link; a link already out takes a fresh one", () => {
    expect(payLinkProblem(base)).toBeNull();
    expect(payLinkProblem({ ...base, quoteStatus: "viewed" })).toBeNull();
    expect(payLinkProblem({ ...base, state: "awaiting_payment" })).toBeNull();
    // a link already out keeps the quote open past its validity (it is never expired by a read)
    expect(
      payLinkProblem({ ...base, state: "awaiting_payment", now: "2026-12-20T00:00:00.000Z" }),
    ).toBeNull();
  });

  it("refuses a paid quote, one not sent, a new link past validity, and an unapproved quote with minors", () => {
    expect(payLinkProblem({ ...base, state: "paid" })?.code).toBe(
      "facilities_package_already_paid",
    );
    expect(payLinkProblem({ ...base, state: "withdrawn" })?.code).toBe(
      "facilities_package_pay_link_withdrawn",
    );
    const notOut: QuoteStatus[] = ["draft", "accepted", "declined", "expired", "replaced"];
    for (const s of notOut)
      expect(payLinkProblem({ ...base, quoteStatus: s })?.code).toBe(
        "facilities_package_pay_link_not_sendable",
      );
    expect(payLinkProblem({ ...base, now: "2026-12-11T00:00:00.000Z" })?.code).toBe(
      "facilities_hire_quote_validity_passed",
    );
    expect(payLinkProblem({ ...base, minorsTakePart: true })?.code).toBe(
      "facilities_package_needs_approval",
    );
    expect(payLinkProblem({ ...base, minorsTakePart: true, approvedBy: "usr_other" })).toBeNull();
  });
});

describe("payLinkInvoiceLines", () => {
  const lines = [
    { key: "package:fhp_x", amountMinor: 150_000 },
    { key: "package_extra:fhx_room", amountMinor: 0 },
    { key: "extra:fhx_lights", amountMinor: 12_000 },
  ];

  it("charges each priced line and the deposit on its own line, adding up to what is due now", () => {
    const out = payLinkInvoiceLines({
      kind: "party",
      lines,
      depositMinor: 30_000,
      dueNowMinor: 192_000,
    });
    expect(out).toEqual([
      { description: "Party package", quantity: 1, unitMinor: 150_000 },
      { description: "Extra", quantity: 1, unitMinor: 12_000 },
      { description: HIRE_DEPOSIT_LINE, quantity: 1, unitMinor: 30_000 },
    ]);
  });

  it("generic words only: never a name from the quote", () => {
    const out = payLinkInvoiceLines({
      kind: "event",
      lines,
      depositMinor: 0,
      dueNowMinor: 162_000,
    });
    expect(out.map((l) => l.description)).toEqual(["Event package", "Extra"]);
  });

  it("refuses lines that do not add up to the amount due (tampering or drift), a bad amount, and nothing to charge", () => {
    expect(() =>
      payLinkInvoiceLines({ kind: "event", lines, depositMinor: 0, dueNowMinor: 162_001 }),
    ).toThrow(/add up/);
    expect(() =>
      payLinkInvoiceLines({
        kind: "event",
        lines: [{ key: "package:p", amountMinor: -1 }],
        depositMinor: 0,
        dueNowMinor: -1,
      }),
    ).toThrow();
    expect(() =>
      payLinkInvoiceLines({
        kind: "event",
        lines: [{ key: "package:p", amountMinor: 0 }],
        depositMinor: 0,
        dueNowMinor: 0,
      }),
    ).toThrow(/nothing to charge/);
  });
});

describe("withdrawProblem and payLinkOpen", () => {
  it("a link out, or a space held for one, can be withdrawn; nothing else", () => {
    expect(withdrawProblem({ state: "awaiting_payment", holdsSpace: true })).toBeNull();
    expect(withdrawProblem({ state: "quoted", holdsSpace: true })).toBeNull();
    expect(withdrawProblem({ state: "quoted", holdsSpace: false })?.code).toBe(
      "facilities_package_no_pay_link",
    );
    expect(withdrawProblem({ state: "paid", holdsSpace: true })?.code).toBe(
      "facilities_package_already_paid",
    );
    expect(withdrawProblem({ state: "withdrawn", holdsSpace: false })?.code).toBe(
      "facilities_package_pay_link_withdrawn",
    );
  });

  it("a quote with a link out (or a held space) is locked", () => {
    expect(payLinkOpen({ state: "awaiting_payment", holdsSpace: true })).toBe(true);
    expect(payLinkOpen({ state: "quoted", holdsSpace: true })).toBe(true);
    expect(payLinkOpen({ state: "quoted", holdsSpace: false })).toBe(false);
    expect(payLinkOpen({ state: "paid", holdsSpace: true })).toBe(false);
    expect(payLinkOpen({ state: "withdrawn", holdsSpace: false })).toBe(false);
  });
});

describe("paidMatches", () => {
  it("only the exact amount in the quote's currency confirms", () => {
    const expected = { dueNowMinor: 192_000, currency: "AED" };
    expect(paidMatches(expected, { amountMinor: 192_000, currency: "AED" })).toBe(true);
    expect(paidMatches(expected, { amountMinor: 192_000, currency: "aed" })).toBe(true);
    expect(paidMatches(expected, { amountMinor: 191_999, currency: "AED" })).toBe(false);
    expect(paidMatches(expected, { amountMinor: 192_001, currency: "AED" })).toBe(false);
    expect(paidMatches(expected, { amountMinor: 192_000, currency: "SAR" })).toBe(false);
    expect(paidMatches(expected, { amountMinor: 192_000.5, currency: "AED" })).toBe(false);
  });
});
