import { describe, expect, it } from "vitest";

import type { Iso } from "../ids";
import {
  canMoveQuote,
  formatQuoteNumber,
  hireQuoteLines,
  hireRoute,
  MAX_EXTRA_COUNT,
  MAX_EXTRA_PRICE_MINOR,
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

  it("a count above the limit is held to it", () => {
    const r = hireQuoteLines({
      pricing: PADEL,
      start: START,
      end: END,
      timeZone: TZ,
      extras: [{ extra: GOALS, count: 5_000 }],
    });
    expect(r.lines.find((l) => l.key === "extra:goals")!.quantity).toBe(MAX_EXTRA_COUNT);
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
        vat: { mode: "added", rateBps: 500 },
        lines: lines.map((amountMinor) => ({ amountMinor })),
        payToConfirmBps: 10_000,
      });
    expect(money([450_000, 300_000])).toMatchObject({ vatMinor: 37_500, totalMinor: 787_500 });
    expect(money([700_000])).toMatchObject({ vatMinor: 35_000, totalMinor: 735_000 });
  });

  it("a deposit is never part of the VAT base", () => {
    const t = quoteTotals({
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
  const base = { vat: { mode: "included" as const, rateBps: 500 }, payToConfirmBps: 10_000 };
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

  it("expires after its validity", () => {
    expect(quoteExpired(at("2026-11-18T19:59:59.000Z"), at("2026-11-18T19:00:00.000Z"))).toBe(
      false,
    );
    expect(quoteExpired(at("2026-11-18T19:59:59.000Z"), at("2026-11-18T20:00:00.000Z"))).toBe(true);
  });
});
