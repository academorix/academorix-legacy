import { describe, expect, it } from "vitest";

import { computeTax, splitGross, vatOnNet } from "../commerce/tax";
import { providerStepMinor, roundToStepMinor } from "../commerce/amounts";
import type { Iso } from "../ids";
import {
  canAcceptQuote,
  canMoveQuote,
  formatQuoteNumber,
  hireQuoteLines,
  hireRoute,
  MAX_EXTRA_COUNT,
  MAX_EXTRA_PRICE_MINOR,
  HIRE_HOURS_LIMIT,
  hireHoursLimitOf,
  MAX_HIRE_HOURS,
  MAX_LEAD_MIN_HOURS,
  MAX_MIN_MINUTES,
  quoteExpired,
  quoteTotals,
  validateExtra,
  validateTerms,
  windowProblem,
  type HireExtra,
  type HireTerms,
} from "./hire-quotes";
import type { FacilityPricing } from "./pricing";

/* The wave 6 brief's own figures (AED, minor units): the checks that the chain adds up as the boards say. */

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6] as never;
// Padel: AED 150.00 off-peak, AED 200.00 peak (17:00 to 22:00 every day), deposit AED 300.00
const PADEL: FacilityPricing = {
  currency: "AED",
  hourlyMinor: 15_000,
  peakHourlyMinor: 20_000,
  peak: [{ weekdays: ALL_DAYS, from: "17:00", to: "22:00" }],
  depositMinor: 30_000,
};
const LIGHTS: HireExtra = {
  id: "lights",
  name: "Court lights",
  kind: "lights",
  priceMinor: 6_000,
  unit: "hour",
};
const GOALS: HireExtra = {
  id: "goals",
  name: "Goals",
  kind: "equipment",
  priceMinor: 4_000,
  unit: "booking",
};
const REFEREE: HireExtra = {
  id: "ref",
  name: "A referee",
  kind: "person",
  priceMinor: 10_000,
  unit: "hour",
};
const TZ = "Asia/Dubai";
const at = (s: string) => s as Iso;
// Sat 21 Nov 2026, 18:00 to 19:00 Dubai time = 14:00 to 15:00 UTC
const START = at("2026-11-21T14:00:00.000Z");
const END = at("2026-11-21T15:00:00.000Z");

describe("a hire quote (Nadia Karam, Padel 1)", () => {
  const { lines, minutes } = hireQuoteLines({
    pricing: PADEL,
    start: START,
    end: END,
    timeZone: TZ,
    extras: [{ extra: LIGHTS }],
  });

  it("prices the space by band and each extra by its unit", () => {
    expect(minutes).toBe(60);
    expect(lines).toEqual([
      { key: "space.peak", quantity: 1, unitMinor: 20_000, amountMinor: 20_000 },
      { key: "extra:lights", quantity: 1, unitMinor: 6_000, amountMinor: 6_000 },
    ]);
  });

  it("totals AED 260.00 with VAT included AED 12.38, deposit AED 300.00, pay now AED 560.00", () => {
    const t = quoteTotals({
      currency: "AED",
      vat: { mode: "included", rateBps: 500 },
      lines,
      depositMinor: PADEL.depositMinor,
      payToConfirmBps: 10_000,
    });
    expect(t.totalMinor).toBe(26_000);
    expect(t.vatMinor).toBe(1_238);
    expect(t.netMinor + t.vatMinor).toBe(t.totalMinor);
    expect(t.depositMinor).toBe(30_000);
    expect(t.dueNowMinor).toBe(56_000);
  });
});

describe("extras by unit", () => {
  it("an hourly extra follows the hire's length; a booking extra is once; a count multiplies", () => {
    const twoHours = hireQuoteLines({
      pricing: PADEL,
      start: START,
      end: at("2026-11-21T16:00:00.000Z"),
      timeZone: TZ,
      extras: [{ extra: REFEREE }, { extra: GOALS }, { extra: GOALS, count: 2 }],
    });
    const byKey = twoHours.lines.filter((l) => l.key.startsWith("extra:"));
    expect(byKey.map((l) => l.amountMinor)).toEqual([20_000, 4_000, 8_000]); // 2 h x 100.00, 40.00, 2 x 40.00
  });

  it("an hourly extra with a count shows hours x count, and quantity x unit is its amount", () => {
    const r = hireQuoteLines({
      pricing: PADEL,
      start: START,
      end: at("2026-11-21T16:00:00.000Z"), // two hours
      timeZone: TZ,
      extras: [{ extra: LIGHTS, count: 2 }, { extra: REFEREE }],
    });
    const lights = r.lines.find((l) => l.key === "extra:lights")!;
    expect(lights).toEqual({
      key: "extra:lights",
      quantity: 4,
      unitMinor: 6_000,
      amountMinor: 24_000,
    });
    for (const l of r.lines.filter((x) => x.key.startsWith("extra:")))
      expect(l.quantity * l.unitMinor).toBe(l.amountMinor);
  });

  it("a fraction of an hour is rounded once on the line: quantity x unit is within half a minor unit", () => {
    const odd: HireExtra = { ...LIGHTS, id: "odd", priceMinor: 1_001 };
    const r = hireQuoteLines({
      pricing: PADEL,
      start: START,
      end: at("2026-11-21T14:15:00.000Z"), // 15 minutes
      timeZone: TZ,
      extras: [{ extra: odd }, { extra: odd, count: 3 }],
    });
    const extras = r.lines.filter((x) => x.key.startsWith("extra:"));
    expect(extras.map((l) => l.amountMinor)).toEqual([250, 751]); // 250.25 and 750.75, rounded once each
    for (const l of extras)
      expect(Math.abs(l.quantity * l.unitMinor - l.amountMinor)).toBeLessThanOrEqual(0.5);
  });

  it("a count is a whole number from 1 to the limit: the limits themselves are accepted (V5b)", () => {
    const qty = (count: number) =>
      hireQuoteLines({
        pricing: PADEL,
        start: START,
        end: END,
        timeZone: TZ,
        extras: [{ extra: GOALS, count }],
      }).lines.find((l) => l.key === "extra:goals")!;
    expect(qty(1)).toMatchObject({ quantity: 1, amountMinor: 4_000 });
    expect(qty(MAX_EXTRA_COUNT)).toMatchObject({
      quantity: MAX_EXTRA_COUNT,
      amountMinor: 4_000 * MAX_EXTRA_COUNT,
    });
  });

  it("a count that is not a whole number from 1 to the limit is refused, never charged as 1 (V5b)", () => {
    for (const count of [
      0,
      -1,
      -0.5,
      0.5,
      1.5,
      NaN,
      Infinity,
      -Infinity,
      MAX_EXTRA_COUNT + 1,
      5_000,
      "2" as never,
      null as never,
      {} as never,
    ])
      for (const extra of [GOALS, LIGHTS])
        expect(
          () =>
            hireQuoteLines({
              pricing: PADEL,
              start: START,
              end: END,
              timeZone: TZ,
              extras: [{ extra, count }],
            }),
          String(count),
        ).toThrow(/whole number from 1 to 100/);
  });

  it("splits a hire across the peak edge into two space lines", () => {
    // 16:00 to 18:00 Dubai: one off-peak hour, one peak hour
    const r = hireQuoteLines({
      pricing: PADEL,
      start: at("2026-11-21T12:00:00.000Z"),
      end: at("2026-11-21T14:00:00.000Z"),
      timeZone: TZ,
      extras: [],
    });
    expect(r.lines.map((l) => [l.key, l.amountMinor])).toEqual([
      ["space.off_peak", 15_000],
      ["space.peak", 20_000],
    ]);
  });
});

describe("sponsorship quotes: VAT added", () => {
  it("Harbour Bakehouse: AED 14,400.00 + VAT AED 720.00 = AED 15,120.00, half to confirm AED 7,560.00", () => {
    const t = quoteTotals({
      currency: "AED",
      vat: { mode: "added", rateBps: 500 },
      lines: [{ amountMinor: 1_200_000 }, { amountMinor: 240_000 }],
      payToConfirmBps: 5_000,
    });
    expect(t).toMatchObject({
      subtotalMinor: 1_440_000,
      netMinor: 1_440_000,
      vatMinor: 72_000,
      totalMinor: 1_512_000,
      payToConfirmMinor: 756_000,
      dueNowMinor: 756_000,
    });
  });

  it("Brightside Dental AED 7,500.00 + VAT 375.00 = 7,875.00; Palmgate AED 7,000.00 = 7,350.00", () => {
    const money = (lines: number[]) =>
      quoteTotals({
        currency: "AED",
        vat: { mode: "added", rateBps: 500 },
        lines: lines.map((amountMinor) => ({ amountMinor })),
        payToConfirmBps: 10_000,
      });
    expect(money([450_000, 300_000])).toMatchObject({ vatMinor: 37_500, totalMinor: 787_500 });
    expect(money([700_000])).toMatchObject({ vatMinor: 35_000, totalMinor: 735_000 });
  });

  it("a deposit is never part of the VAT base", () => {
    const t = quoteTotals({
      currency: "AED",
      vat: { mode: "added", rateBps: 500 },
      lines: [{ amountMinor: 900_000 }],
      depositMinor: 900_000,
      payToConfirmBps: 10_000,
    });
    expect(t.vatMinor).toBe(45_000);
    expect(t.dueNowMinor).toBe(945_000 + 900_000);
  });
});

describe("quoteTotals refuses what is not money", () => {
  const base = {
    vat: { mode: "included" as const, rateBps: 500 },
    currency: "AED",
    payToConfirmBps: 10_000,
  };
  it("a negative or fractional line, a bad deposit, a bad VAT rate, a share over 100 percent", () => {
    expect(() => quoteTotals({ ...base, lines: [{ amountMinor: -1 }] })).toThrow();
    expect(() => quoteTotals({ ...base, lines: [{ amountMinor: 10.5 }] })).toThrow();
    expect(() => quoteTotals({ ...base, lines: [], depositMinor: -5 })).toThrow();
    expect(() =>
      quoteTotals({ ...base, lines: [], vat: { mode: "included", rateBps: -1 } }),
    ).toThrow();
    expect(() => quoteTotals({ ...base, lines: [], payToConfirmBps: 10_001 })).toThrow();
  });

  it("no lines is a zero quote, not an error", () => {
    expect(quoteTotals({ ...base, lines: [] }).totalMinor).toBe(0);
  });
});

describe("a quote's totals are the invoice's, to the fils (V5c)", () => {
  /*
   * Commerce issues VAT PER LINE, half-up, then sums (`computeTax`, rounding "line"): the FTA's and ZATCA's method. A
   * hire's lines hold VAT (gross entry: the net is rounded and VAT is the rest); a sponsorship's do not (net entry: VAT
   * on each line). `quoteTotals` calls that very function with the quote's currency, so these tests pin equality with
   * commerce's own output for the same lines; they do not repeat its arithmetic.
   */
  const LINE_SETS: readonly (readonly number[])[] = [
    [],
    [1],
    [10, 10, 10],
    [999, 1, 1_001],
    [20_000, 6_000],
    [3_333, 3_333, 3_334],
    [12_345, 6_789, 101, 55],
    [1_000_000, 1],
  ];
  const CURRENCIES = ["AED", "SAR", "KWD", "BHD", "OMR"] as const;
  const RATES = [0, 500, 1_500, 1_000];

  it("equals commerce's computeTax for the same lines, in every currency, rate and mode", () => {
    for (const currency of CURRENCIES)
      for (const rateBps of RATES)
        for (const mode of ["included", "added"] as const)
          for (const amounts of LINE_SETS) {
            const t = quoteTotals({
              vat: { mode, rateBps },
              currency,
              lines: amounts.map((amountMinor) => ({ amountMinor })),
              payToConfirmBps: 10_000,
            });
            const c = computeTax(
              amounts.map((a) => ({ quantity: 1, unitMinor: a, discountMinor: 0 })),
              rateBps,
              { entry: mode === "included" ? "gross" : "net", rounding: "line" },
              currency,
            );
            const why = `${currency} ${rateBps} ${mode} ${amounts.join(",")}`;
            expect(t.subtotalMinor, why).toBe(c.subtotal);
            expect(t.netMinor, why).toBe(c.net);
            expect(t.vatMinor, why).toBe(c.tax);
            expect(t.totalMinor, why).toBe(c.total);
            // the document adds up
            expect(t.netMinor + t.vatMinor, why).toBe(t.totalMinor);
            // VAT included: the total is the sum of the lines; VAT added: the net is
            expect(t.totalMinor - t.vatMinor, why).toBe(
              mode === "included" ? t.netMinor : t.subtotalMinor,
            );
          }
  });

  it("follows the academy's tax.rounding: per line (default) or once on the document, equal to computeTax either way", () => {
    // three lines of 10 minor at 5% added: per line each rounds to 1 (3 in all), once on the 30 it is 1.5 -> 2
    const lines = [{ amountMinor: 10 }, { amountMinor: 10 }, { amountMinor: 10 }];
    const base = {
      vat: { mode: "added" as const, rateBps: 500 },
      currency: "AED",
      lines,
      payToConfirmBps: 10_000,
    };
    for (const rounding of ["line", "document"] as const) {
      const t = quoteTotals({ ...base, rounding });
      const c = computeTax(
        lines.map((l) => ({ quantity: 1, unitMinor: l.amountMinor, discountMinor: 0 })),
        500,
        { entry: "net", rounding },
        "AED",
      );
      expect(t.vatMinor, rounding).toBe(c.tax);
      expect(t.totalMinor, rounding).toBe(c.total);
    }
    expect(quoteTotals({ ...base, rounding: "line" }).vatMinor).toBe(3);
    expect(quoteTotals({ ...base, rounding: "document" }).vatMinor).toBe(2);
    expect(quoteTotals(base).vatMinor).toBe(3); // no policy given: per line, as before
  });

  it("rounds VAT per line, not once on the subtotal (three lines of 0.10 at 5%, VAT included)", () => {
    // Per line splitGross(10, 500) is net 10, VAT 0, so the invoice carries no VAT; one rounding on the 0.30 subtotal
    // would have said 0.01 and made the quote a fils different from the invoice.
    expect(splitGross(30, 500).tax).toBe(1);
    const t = quoteTotals({
      vat: { mode: "included", rateBps: 500 },
      currency: "AED",
      lines: [{ amountMinor: 10 }, { amountMinor: 10 }, { amountMinor: 10 }],
      payToConfirmBps: 10_000,
    });
    expect(t).toMatchObject({ netMinor: 30, vatMinor: 0, totalMinor: 30 });
    // VAT added: each line's VAT is rounded half-up on its own (10 x 5% = 0.5 rounds to 1), so three lines carry 3
    const added = quoteTotals({
      vat: { mode: "added", rateBps: 500 },
      currency: "AED",
      lines: [{ amountMinor: 10 }, { amountMinor: 10 }, { amountMinor: 10 }],
      payToConfirmBps: 10_000,
    });
    expect(vatOnNet(30, 500)).toBe(2);
    expect(added).toMatchObject({ netMinor: 30, vatMinor: 3, totalMinor: 33 });
  });

  it("a three-decimal currency is stepped to amounts ending in 0 (KWD 1.005 is KWD 1.010)", () => {
    expect(providerStepMinor("KWD")).toBe(10);
    const t = quoteTotals({
      vat: { mode: "added", rateBps: 500 },
      currency: "KWD",
      lines: [{ amountMinor: 1_005 }, { amountMinor: 2_503 }],
      payToConfirmBps: 5_000,
    });
    expect(roundToStepMinor(1_005, 10)).toBe(1_010);
    expect(t).toMatchObject({
      subtotalMinor: 3_510, // 1.010 + 2.500
      netMinor: 3_510,
      vatMinor: 50 + 130, // 50.5 steps to 50 and 125 to 130, each half-up
      totalMinor: 3_690,
      payToConfirmMinor: 1_850,
    });
    for (const n of [t.subtotalMinor, t.netMinor, t.vatMinor, t.totalMinor, t.payToConfirmMinor])
      expect(n % 10).toBe(0);
  });

  it("the share paid to confirm is stepped too, and an off-step deposit is refused for a card currency", () => {
    const base = {
      vat: { mode: "added" as const, rateBps: 0 },
      currency: "OMR",
      lines: [{ amountMinor: 1_010 }],
    };
    // 1.010 x 33.33% = 336.633 minor -> 340 on the step
    expect(quoteTotals({ ...base, payToConfirmBps: 3_333 }).payToConfirmMinor).toBe(340);
    expect(() => quoteTotals({ ...base, depositMinor: 5_005, payToConfirmBps: 5_000 })).toThrow(
      /must end in 0/,
    );
    expect(quoteTotals({ ...base, depositMinor: 5_000, payToConfirmBps: 5_000 }).dueNowMinor).toBe(
      510 + 5_000,
    );
  });

  it("a quote needs a currency; AED keeps its two decimals untouched", () => {
    const base = {
      vat: { mode: "included" as const, rateBps: 500 },
      lines: [{ amountMinor: 1_005 }],
      payToConfirmBps: 10_000,
    };
    expect(() => quoteTotals({ ...base, currency: "" })).toThrow(/currency/);
    expect(() => quoteTotals({ ...base, currency: undefined as never })).toThrow(/currency/);
    expect(quoteTotals({ ...base, currency: "AED" }).totalMinor).toBe(1_005);
  });

  it("hire lines for a three-decimal currency are stepped, so the lines add up to the subtotal", () => {
    const kwd: FacilityPricing = {
      ...PADEL,
      currency: "KWD",
      peakHourlyMinor: 20_005,
      hourlyMinor: 15_005,
    };
    const odd: HireExtra = { ...LIGHTS, id: "odd", priceMinor: 1_001 };
    const r = hireQuoteLines({
      pricing: kwd,
      start: START,
      end: at("2026-11-21T14:15:00.000Z"), // 15 minutes, peak
      timeZone: TZ,
      extras: [{ extra: odd }, { extra: GOALS, count: 3 }],
    });
    for (const l of r.lines) expect(l.amountMinor % 10, l.key).toBe(0);
    const t = quoteTotals({
      vat: { mode: "included", rateBps: 500 },
      currency: "KWD",
      lines: r.lines,
      payToConfirmBps: 10_000,
    });
    expect(t.subtotalMinor).toBe(r.lines.reduce((n, l) => n + l.amountMinor, 0));
  });
});

describe("who may hire, and where a request goes", () => {
  it("an adult goes to the space's ending", () => {
    for (const ending of ["book_pay", "quote", "contact"] as const)
      expect(hireRoute({ ending, hirerIsAdult: true, minorsTakePart: false })).toBe(ending);
  });

  it("under 18 never hires; anyone under 18 taking part sends it for approval whatever the ending", () => {
    expect(hireRoute({ ending: "book_pay", hirerIsAdult: false, minorsTakePart: false })).toBe(
      "refused",
    );
    expect(hireRoute({ ending: "book_pay", hirerIsAdult: false, minorsTakePart: true })).toBe(
      "refused",
    );
    expect(hireRoute({ ending: "book_pay", hirerIsAdult: true, minorsTakePart: true })).toBe(
      "approval",
    );
    expect(hireRoute({ ending: "contact", hirerIsAdult: true, minorsTakePart: true })).toBe(
      "approval",
    );
  });
});

describe("hireRoute fails closed (V5a)", () => {
  const adult = (minorsTakePart: unknown, ...ending: unknown[]) =>
    hireRoute({
      ending: ending.length > 0 ? ending[0] : "book_pay",
      hirerIsAdult: true,
      minorsTakePart,
    });

  it("anything but an explicit false sends the request for approval, never to book and pay", () => {
    expect(adult(false)).toBe("book_pay");
    for (const v of [true, undefined, null, 0, 1, "", "false", "no", [], {}, NaN])
      expect(adult(v), String(v)).toBe("approval");
    // the key missing altogether
    expect(hireRoute({ ending: "book_pay", hirerIsAdult: true } as never)).toBe("approval");
  });

  it("an unknown ending is refused, not passed on", () => {
    for (const e of ["pay", "BOOK_PAY", "", undefined, null, 3, {}])
      expect(adult(false, e), String(e)).toBe("refused");
    expect(adult(true, "nope")).toBe("refused");
  });

  it("only an explicit true adult may hire", () => {
    for (const v of [false, undefined, null, 1, "true"])
      expect(
        hireRoute({ ending: "quote", hirerIsAdult: v, minorsTakePart: false }),
        String(v),
      ).toBe("refused");
  });
});

describe("terms and the booking window", () => {
  const terms: HireTerms = {
    ending: "book_pay",
    minMinutes: 60,
    leadMinHours: 24,
    leadMaxDays: 60,
  };
  const now = at("2026-11-14T06:30:00.000Z");

  it("accepts the brief's terms and refuses the nonsensical", () => {
    expect(validateTerms(terms)).toBeNull();
    expect(validateTerms({ ...terms, ending: "nope" as never })).not.toBeNull();
    expect(validateTerms({ ...terms, minMinutes: 20 })).not.toBeNull();
    expect(validateTerms({ ...terms, minMinutes: 0 })).not.toBeNull();
    expect(validateTerms({ ...terms, leadMaxDays: 0 })).not.toBeNull();
    expect(validateTerms({ ...terms, leadMinHours: 48, leadMaxDays: 1 })).not.toBeNull();
    expect(validateTerms({ ...terms, minMinutes: MAX_MIN_MINUTES })).toBeNull();
    expect(validateTerms({ ...terms, minMinutes: MAX_MIN_MINUTES + 15 })).not.toBeNull();
    expect(validateTerms({ ...terms, minMinutes: 3_000_000_015 })).not.toBeNull(); // would overflow a 32-bit column
    expect(
      validateTerms({ ...terms, leadMinHours: MAX_LEAD_MIN_HOURS + 1, leadMaxDays: 366 }),
    ).not.toBeNull();
  });

  it("the terms may name a longest hire: whole quarter hours, from the shortest hire up to a day (V5d)", () => {
    expect(validateTerms({ ...terms, maxMinutes: 240 })).toBeNull();
    expect(validateTerms({ ...terms, maxMinutes: 60 })).toBeNull(); // equal to the shortest is allowed
    expect(validateTerms({ ...terms, maxMinutes: 24 * 60 })).toBeNull();
    for (const maxMinutes of [45, 0, -60, 61, 24 * 60 + 15, 1.5, Number.NaN, 3_000_000_015])
      expect(validateTerms({ ...terms, maxMinutes }), String(maxMinutes)).not.toBeNull();
    expect(validateTerms({ ...terms, minMinutes: 120, maxMinutes: 60 })).not.toBeNull(); // below the shortest
  });

  it("a window longer than the terms' longest hire is refused, and the general day limit still holds", () => {
    const start = at("2026-11-21T14:00:00.000Z");
    const t = { ...terms, maxMinutes: 120 };
    expect(windowProblem(t, now, start, at("2026-11-21T16:00:00.000Z"))).toBeNull(); // exactly 2 h
    expect(windowProblem(t, now, start, at("2026-11-21T16:15:00.000Z"))).toMatch(/longest hire/);
    // with no longest hire in the terms the general limit of a day applies
    expect(windowProblem(terms, now, start, at("2026-11-22T14:00:00.000Z"))).toBeNull();
    expect(windowProblem(terms, now, start, at("2026-11-22T14:15:00.000Z"))).toMatch(/24 hours/);
  });

  it("a window is allowed from 24 hours to 60 days ahead and no shorter than the shortest hire", () => {
    const ok = windowProblem(
      terms,
      now,
      at("2026-11-21T14:00:00.000Z"),
      at("2026-11-21T15:00:00.000Z"),
    );
    expect(ok).toBeNull();
    expect(
      windowProblem(terms, now, at("2026-11-21T14:00:00.000Z"), at("2026-11-21T14:30:00.000Z")),
    ).toMatch(/shortest/);
    expect(
      windowProblem(terms, now, at("2026-11-14T20:00:00.000Z"), at("2026-11-14T21:00:00.000Z")),
    ).toMatch(/notice/);
    expect(
      windowProblem(terms, now, at("2027-02-20T14:00:00.000Z"), at("2027-02-20T15:00:00.000Z")),
    ).toMatch(/ahead/);
    expect(
      windowProblem(terms, now, at("2026-11-21T15:00:00.000Z"), at("2026-11-21T14:00:00.000Z")),
    ).toMatch(/after the start/);
  });

  it("a window is at most 24 hours: exactly 24 is allowed, a minute more is refused (V5d)", () => {
    expect(MAX_HIRE_HOURS).toBe(24);
    const start = at("2026-11-21T14:00:00.000Z");
    expect(windowProblem(terms, now, start, at("2026-11-22T14:00:00.000Z"))).toBeNull();
    expect(windowProblem(terms, now, start, at("2026-11-22T14:01:00.000Z"))).toMatch(
      /24 hours at most/,
    );
    expect(windowProblem(terms, now, start, at("2026-12-21T14:00:00.000Z"))).toMatch(/recurring/);
  });

  it("holds a window to the academy's own longest hire, never past 14 days (VN-4)", () => {
    expect(HIRE_HOURS_LIMIT).toBe(336);
    const start = at("2026-11-21T14:00:00.000Z");
    // 72 hours set: three days pass, a minute more does not.
    expect(windowProblem(terms, now, start, at("2026-11-24T14:00:00.000Z"), 72)).toBeNull();
    expect(windowProblem(terms, now, start, at("2026-11-24T14:01:00.000Z"), 72)).toMatch(
      /72 hours at most/,
    );
    // A shorter limit is honoured too.
    expect(windowProblem(terms, now, start, at("2026-11-21T20:00:00.000Z"), 4)).toMatch(
      /4 hours at most/,
    );
    // The 14-day ceiling itself is allowed.
    expect(windowProblem(terms, now, start, at("2026-12-05T14:00:00.000Z"), 336)).toBeNull();
    // Anything outside 1..336 falls back to the default day.
    for (const bad of [0, -1, 337, 1.5, Number.NaN]) {
      expect(hireHoursLimitOf(bad), String(bad)).toBe(MAX_HIRE_HOURS);
      expect(windowProblem(terms, now, start, at("2026-11-22T14:01:00.000Z"), bad)).toMatch(
        /24 hours at most/,
      );
    }
  });
});

describe("extras", () => {
  it("validates a name, a kind, a unit and a whole non-negative price", () => {
    expect(validateExtra(LIGHTS)).toBeNull();
    expect(validateExtra({ ...LIGHTS, name: "  " })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, kind: "drone" as never })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, unit: "week" as never })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, priceMinor: -1 })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, priceMinor: 1.5 })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, priceMinor: MAX_EXTRA_PRICE_MINOR })).toBeNull();
    expect(validateExtra({ ...LIGHTS, priceMinor: MAX_EXTRA_PRICE_MINOR + 1 })).not.toBeNull();
    expect(validateExtra({ ...LIGHTS, priceMinor: 3_000_000_000 })).not.toBeNull(); // would overflow a 32-bit column
  });
});

describe("a quote's life", () => {
  it("moves forward only: draft to sent, then viewed, accepted, declined, expired or replaced", () => {
    expect(canMoveQuote("draft", "sent")).toBe(true);
    expect(canMoveQuote("draft", "accepted")).toBe(false);
    expect(canMoveQuote("sent", "viewed")).toBe(true);
    expect(canMoveQuote("sent", "replaced")).toBe(true);
    expect(canMoveQuote("viewed", "accepted")).toBe(true);
  });

  it("accepted, declined, expired and replaced are final", () => {
    for (const s of ["accepted", "declined", "expired", "replaced"] as const)
      for (const to of [
        "draft",
        "sent",
        "viewed",
        "accepted",
        "declined",
        "expired",
        "replaced",
      ] as const)
        expect(canMoveQuote(s, to), `${s} -> ${to}`).toBe(false);
  });

  it("numbers a quote QT-year-0001", () => {
    expect(formatQuoteNumber(2026, 47)).toBe("QT-2026-0047");
    expect(formatQuoteNumber(2026, 12345)).toBe("QT-2026-12345");
    expect(() => formatQuoteNumber(2026, 0)).toThrow();
    expect(() => formatQuoteNumber(26, 1)).toThrow();
  });

  it("an expired quote cannot be accepted, whatever its stored status (V5d)", () => {
    const validUntil = at("2026-11-18T19:59:59.000Z");
    const open = at("2026-11-18T19:00:00.000Z");
    const late = at("2026-11-18T20:00:00.000Z");
    for (const s of ["sent", "viewed"] as const) {
      expect(canAcceptQuote(s, validUntil, open), s).toBe(true);
      expect(canAcceptQuote(s, validUntil, late), s).toBe(false);
    }
    // the validity's last instant still counts as open
    expect(canAcceptQuote("sent", validUntil, validUntil)).toBe(true);
    // a status that cannot move to accepted stays refused even inside the validity
    for (const s of ["draft", "accepted", "declined", "expired", "replaced"] as const)
      expect(canAcceptQuote(s, validUntil, open), s).toBe(false);
    // an unreadable date is refused, never treated as open
    expect(canAcceptQuote("sent", "not a date" as Iso, open)).toBe(false);
  });

  it("expires after its validity", () => {
    expect(quoteExpired(at("2026-11-18T19:59:59.000Z"), at("2026-11-18T19:00:00.000Z"))).toBe(
      false,
    );
    expect(quoteExpired(at("2026-11-18T19:59:59.000Z"), at("2026-11-18T20:00:00.000Z"))).toBe(true);
  });
});
