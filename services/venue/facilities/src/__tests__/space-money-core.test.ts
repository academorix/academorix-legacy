import {
  DEFAULT_PUBLIC_RULES,
  isId,
  zonedWallToUtc,
  type FacilityBooking,
  type Id,
  type IdKind,
  type FacilityPricing,
  type FacilityProfile,
  type SchedulingResource,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  bpsOf,
  bucketsOf,
  callerProblem,
  ceilDiv,
  changeBpsOf,
  cleanNote,
  deciderProblem,
  effectiveStatus,
  floorDiv,
  lookbackOf,
  offPeakSuggestions,
  priceStep,
  proposalProblem,
  readNotes,
  spaceUseReport,
  suggestedPrice,
  suggestionNotePrompt,
  suggestionNoteSystemPrompt,
  templateNote,
  useRangeProblem,
  withOffPeakPrice,
  type SpaceUseInput,
  type SuggestionDraft,
} from "../modules/venues/functions/space-money-core";

/*
 * ACA-1495 (LV8), the pure half: buckets, the use and income figures, the off-peak suggestion rule, the proposal bounds,
 * the second-person rule and the checks on the Assistant's sentence. Integer minor units and basis points throughout:
 * every figure asserted here is an integer.
 */

/** A public id of `kind`, checked (no cast): the fixtures below name their ids in plain text. */
function id<K extends IdKind>(kind: K, v: string): Id<K> {
  if (!isId(kind, v)) throw new Error(`not a ${kind} id: ${v}`);
  return v;
}

const TZ = "Asia/Dubai"; // UTC+4, no daylight saving
const at = (date: string, hhmm: string) => zonedWallToUtc(`${date}T${hhmm}`, TZ).toISOString();

const venue: SchedulingResource = {
  id: id("resource", "res_venue"),
  kind: "venue",
  name: "Sports Park",
  branchScopeId: id("scope", "scp_branch"),
  parentId: null,
  capacity: null,
  shared: false,
  staffId: null,
  sportKeys: [],
  order: 0,
};
const pitch: SchedulingResource = {
  ...venue,
  id: id("resource", "res_pitch"),
  kind: "pitch",
  name: "Pitch 1",
  parentId: id("resource", "res_venue"),
  order: 1,
};
const half: SchedulingResource = {
  ...venue,
  id: id("resource", "res_half"),
  kind: "pitch",
  name: "Half A",
  parentId: id("resource", "res_pitch"),
  order: 2,
};
const court: SchedulingResource = {
  ...venue,
  id: id("resource", "res_court"),
  kind: "court",
  name: "Court",
  parentId: id("resource", "res_venue"),
  order: 3,
};

/** Open every day 06:00-22:00; peak 17:00-22:00, so 11 off-peak hours (660 minutes) a day. */
const HOURS = [0, 1, 2, 3, 4, 5, 6].map(() => [{ open: "06:00", close: "22:00" }]);
const PRICING: FacilityPricing = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
};

const profile = (
  resourceId: string,
  pricing: FacilityPricing | null,
  version = 3,
): FacilityProfile => ({
  resourceId: id("resource", resourceId),
  openingHours: HOURS,
  pricing,
  publicBooking: DEFAULT_PUBLIC_RULES,
  notes: null,
  version,
});

type BookingOver = Partial<Omit<FacilityBooking, "id" | "resourceId">> & {
  id: string;
  start: string;
  end: string;
  resourceId?: string;
};
const booking = ({ id: bookingId, resourceId, ...over }: BookingOver): FacilityBooking => ({
  id: id("facilityBooking", bookingId),
  resourceId: id("resource", resourceId ?? "res_pitch"),
  kind: "hire",
  status: "confirmed",
  title: "Corporate five-a-side",
  headcount: 10,
  customer: { kind: "external", name: "Invented Hirer", email: null, phone: null },
  quote: { currency: "AED", lines: [], minutes: 120, totalMinor: 40_000 },
  orderId: null,
  source: "console",
  createdByUserId: id("user", "usr_owner"),
  createdAt: at("2026-11-01", "08:00"),
  cancelledAt: null,
  cancelReason: null,
  version: 1,
  ...over,
});

const base = (over: Partial<SpaceUseInput> = {}): SpaceUseInput => ({
  resources: [venue, pitch, half, court],
  profiles: [profile("res_pitch", PRICING), profile("res_court", null)],
  blocks: [],
  bookings: [],
  sessions: [],
  from: "2026-11-02",
  to: "2026-11-08",
  timeZone: TZ,
  currency: "AED",
  ...over,
});

describe("integer arithmetic", () => {
  it("floors and ceils without a float, negatives included", () => {
    expect(floorDiv(7, 2)).toBe(3);
    expect(floorDiv(-7, 2)).toBe(-4);
    expect(ceilDiv(7, 2)).toBe(4);
    expect(ceilDiv(-7, 2)).toBe(-3);
    expect(floorDiv(20_000 * 8_000, 10_000)).toBe(16_000);
  });

  it("basis points are whole, capped at 10000, and 0 over nothing", () => {
    expect(bpsOf(1, 3)).toBe(3333);
    expect(bpsOf(5, 5)).toBe(10_000);
    expect(bpsOf(7, 5)).toBe(10_000);
    expect(bpsOf(3, 0)).toBe(0);
  });

  it("the change is signed basis points, rounded towards zero", () => {
    expect(changeBpsOf(20_000, 16_000)).toBe(-2000);
    expect(changeBpsOf(20_000, 22_000)).toBe(1000);
    expect(changeBpsOf(3, 2)).toBe(-3333);
  });
});

describe("ranges and buckets", () => {
  it("refuses a bad range, a year and a half, and daily buckets over two months", () => {
    expect(useRangeProblem("2026-11-01", "2026-11-30", "week")).toBeNull();
    expect(useRangeProblem("2026-02-30", "2026-03-01", "week")).not.toBeNull();
    expect(useRangeProblem("2026-11-30", "2026-11-01", "week")).toBe(
      "the range ends before it starts",
    );
    expect(useRangeProblem("2025-01-01", "2026-06-30", "month")).toContain("366");
    expect(useRangeProblem("2026-01-01", "2026-03-31", "day")).toContain("daily buckets");
    expect(useRangeProblem("2026-01-01", "2026-01-31", "hour")).toBe(
      "the bucket is day, week or month",
    );
    expect(useRangeProblem("2026-01-01", "2026-12-31", "month")).toBeNull();
  });

  it("weeks run Monday to Sunday and months are calendar months, clipped to the range", () => {
    // 2026-11-04 is a Wednesday.
    expect(bucketsOf("2026-11-04", "2026-11-20", "week")).toEqual([
      { start: "2026-11-04", end: "2026-11-08" },
      { start: "2026-11-09", end: "2026-11-15" },
      { start: "2026-11-16", end: "2026-11-20" },
    ]);
    expect(bucketsOf("2026-11-15", "2027-02-10", "month")).toEqual([
      { start: "2026-11-15", end: "2026-11-30" },
      { start: "2026-12-01", end: "2026-12-31" },
      { start: "2027-01-01", end: "2027-01-31" },
      { start: "2027-02-01", end: "2027-02-10" },
    ]);
    expect(bucketsOf("2026-11-01", "2026-11-03", "day")).toHaveLength(3);
  });

  it("the look-back is the 56 days that end yesterday", () => {
    expect(lookbackOf("2026-11-29")).toEqual({ from: "2026-10-04", to: "2026-11-28" });
  });
});

describe("use and income by space", () => {
  it("splits open time into peak and off-peak and counts only confirmed hires as income", () => {
    const r = spaceUseReport(
      base({
        bookings: [
          // off-peak, confirmed: 2 hours used, 400.00 earned
          booking({
            id: "fbk_1",
            start: at("2026-11-03", "09:00"),
            end: at("2026-11-03", "11:00"),
          }),
          // peak, waiting for payment: used, but pending income
          booking({
            id: "fbk_2",
            status: "pending_payment",
            start: at("2026-11-04", "18:00"),
            end: at("2026-11-04", "19:00"),
            quote: { currency: "AED", lines: [], minutes: 60, totalMinor: 30_000 },
          }),
          // cancelled: neither use nor income
          booking({
            id: "fbk_3",
            status: "cancelled",
            start: at("2026-11-05", "09:00"),
            end: at("2026-11-05", "10:00"),
          }),
          // a hire on the HALF uses the pitch too, but its income is the half's
          booking({
            id: "fbk_4",
            resourceId: "res_half",
            start: at("2026-11-06", "07:00"),
            end: at("2026-11-06", "08:00"),
          }),
          // priced in another currency: counted apart, never added
          booking({
            id: "fbk_5",
            start: at("2026-11-07", "07:00"),
            end: at("2026-11-07", "08:00"),
            quote: { currency: "USD", lines: [], minutes: 60, totalMinor: 9_999 },
          }),
        ],
      }),
      "week",
      new Set(["res_pitch", "res_half"]),
    );
    expect(r.buckets).toEqual([{ start: "2026-11-02", end: "2026-11-08" }]);
    const p = r.rows.find((x) => x.spaceId === "res_pitch");
    expect(p?.name).toBe("Sports Park · Pitch 1");
    expect(p?.ownPrice).toBe(true);
    expect(p?.offPeakHourlyMinor).toBe(20_000);
    const c = p?.cells[0];
    expect(c).toMatchObject({
      availableMinutes: 7 * 16 * 60,
      offPeakAvailableMinutes: 7 * 11 * 60,
      peakAvailableMinutes: 7 * 5 * 60,
      // 2 h + 1 h (half) + 1 h (other currency) off-peak; 1 h peak
      offPeakUsedMinutes: 4 * 60,
      peakUsedMinutes: 60,
      usedMinutes: 5 * 60,
      hireCount: 1,
      hireIncomeMinor: 40_000,
      pendingHireCount: 1,
      pendingHireIncomeMinor: 30_000,
      otherCurrencyHireCount: 1,
    });
    expect(c?.utilisationBps).toBe(bpsOf(300, 7 * 16 * 60));
    expect(c?.offPeakUtilisationBps).toBe(bpsOf(240, 7 * 11 * 60));
    // The half inherits its price; its own hire is its own income.
    const h = r.rows.find((x) => x.spaceId === "res_half");
    expect(h?.ownPrice).toBe(false);
    expect(h?.offPeakHourlyMinor).toBe(20_000);
    expect(h?.cells[0]?.hireIncomeMinor).toBe(40_000);
    // A space the caller does not manage is not in the report at all.
    expect(r.rows.map((x) => x.spaceId)).toEqual(["res_pitch", "res_half"]);
    // Totals add up, and every figure is an integer.
    expect(r.total.hireIncomeMinor).toBe(80_000);
    for (const v of Object.values(r.total)) expect(Number.isInteger(v)).toBe(true);
  });

  it("takes blocks off the open time", () => {
    const r = spaceUseReport(
      base({
        blocks: [
          {
            id: id("facilityBlock", "fbl_1"),
            resourceId: id("resource", "res_venue"),
            kind: "maintenance",
            reason: "Resurfacing",
            start: at("2026-11-02", "06:00"),
            end: at("2026-11-03", "06:00"),
            createdByUserId: id("user", "usr_owner"),
            createdAt: at("2026-10-01", "08:00"),
          },
        ],
      }),
      "day",
      new Set(["res_pitch"]),
    );
    expect(r.rows[0]?.cells[0]?.availableMinutes).toBe(0);
    expect(r.rows[0]?.cells[1]?.availableMinutes).toBe(16 * 60);
  });
});

describe("the suggested price", () => {
  it("steps by the size of the price", () => {
    expect(priceStep(20_000)).toBe(500);
    expect(priceStep(5_000)).toBe(100);
    expect(priceStep(900)).toBe(10);
  });

  it("cuts 20% when very quiet, 10% when quiet, rises 10% when busy, nothing in between", () => {
    expect(suggestedPrice(20_000, 30_000, 1_000)).toEqual({
      direction: "lower",
      suggestedMinor: 16_000,
    });
    expect(suggestedPrice(20_000, 30_000, 3_000)).toEqual({
      direction: "lower",
      suggestedMinor: 18_000,
    });
    expect(suggestedPrice(20_000, 30_000, 9_000)).toEqual({
      direction: "raise",
      suggestedMinor: 22_000,
    });
    expect(suggestedPrice(20_000, 30_000, 6_000)).toBeNull();
  });

  it("rounds down a cut and up a rise to the step, never across the peak price", () => {
    expect(suggestedPrice(17_300, null, 1_000)).toEqual({
      direction: "lower",
      suggestedMinor: 13_500,
    });
    expect(suggestedPrice(17_300, null, 9_000)).toEqual({
      direction: "raise",
      suggestedMinor: 19_500,
    });
    // A rise that would pass the peak price stops at it; at the peak price already, none.
    expect(suggestedPrice(20_000, 21_000, 9_000)).toEqual({
      direction: "raise",
      suggestedMinor: 21_000,
    });
    expect(suggestedPrice(20_000, 20_000, 9_000)).toBeNull();
  });

  it("is always a price a person could propose: never zero, never past the bounds", () => {
    expect(suggestedPrice(1, null, 1_000)).toBeNull();
    expect(suggestedPrice(0, null, 1_000)).toBeNull();
    expect(suggestedPrice(1, null, 9_000)).toBeNull();
    const unproposable: string[] = [];
    for (const current of [7, 11, 19, 99, 101, 999, 1_001, 9_999, 10_001, 123_456])
      for (const bps of [0, 1_999, 3_999, 8_501, 10_000]) {
        const s = suggestedPrice(current, null, bps);
        if (
          s &&
          (!Number.isInteger(s.suggestedMinor) ||
            proposalProblem(s.suggestedMinor, current, null) !== null)
        )
          unproposable.push(`${current}@${bps} -> ${s.suggestedMinor}`);
      }
    expect(unproposable).toEqual([]);
  });
});

describe("off-peak suggestions over the look-back", () => {
  it("suggests a cut for a space whose own price meets mostly unused off-peak time, with its quiet days", () => {
    const run = offPeakSuggestions({
      ...base({ from: "2026-10-04", to: "2026-11-28" }),
      spaceIds: new Set(["res_pitch", "res_half", "res_court"]),
      waiting: new Set(),
    });
    expect(run.drafts).toHaveLength(1);
    const d = run.drafts[0];
    expect(d).toMatchObject({
      spaceId: "res_pitch",
      direction: "lower",
      currentMinor: 20_000,
      suggestedMinor: 16_000,
      changeBps: -2000,
      currency: "AED",
      profileVersion: 3,
    });
    expect(d?.basis.offPeakUsedMinutes).toBe(0);
    expect(d?.basis.quietWeekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // The half inherits its price (the suggestion goes where the price is set); the court has none.
    expect(run.skipped).toEqual([
      { spaceId: "res_half", reason: "inherited_price" },
      { spaceId: "res_court", reason: "no_price" },
    ]);
  });

  it("makes none while a proposed change waits, for other currencies, or with too little open time", () => {
    const look = base({ from: "2026-10-04", to: "2026-11-28" });
    expect(
      offPeakSuggestions({
        ...look,
        spaceIds: new Set(["res_pitch"]),
        waiting: new Set(["res_pitch"]),
      }).skipped,
    ).toEqual([{ spaceId: "res_pitch", reason: "waiting" }]);
    expect(
      offPeakSuggestions({
        ...look,
        currency: "SAR",
        spaceIds: new Set(["res_pitch"]),
        waiting: new Set(),
      }).skipped,
    ).toEqual([{ spaceId: "res_pitch", reason: "other_currency" }]);
    const shortLook = base({ from: "2026-11-28", to: "2026-11-28" });
    expect(
      offPeakSuggestions({ ...shortLook, spaceIds: new Set(["res_pitch"]), waiting: new Set() })
        .skipped,
    ).toEqual([{ spaceId: "res_pitch", reason: "too_little_time" }]);
  });

  it("names no space the caller does not manage", () => {
    const run = offPeakSuggestions({
      ...base({ from: "2026-10-04", to: "2026-11-28" }),
      spaceIds: new Set(["res_court"]),
      waiting: new Set(),
    });
    expect(run.drafts).toEqual([]);
    expect(run.skipped.map((s) => s.spaceId)).toEqual(["res_court"]);
  });
});

describe("a proposed price", () => {
  it("is whole, positive, different, inside half to one and a half times, and never above peak", () => {
    expect(proposalProblem(16_000, 20_000, 30_000)).toBeNull();
    expect(proposalProblem(16_000.5, 20_000, 30_000)).not.toBeNull();
    expect(proposalProblem("16000", 20_000, 30_000)).not.toBeNull();
    expect(proposalProblem(0, 20_000, 30_000)).not.toBeNull();
    expect(proposalProblem(-5, 20_000, 30_000)).not.toBeNull();
    expect(proposalProblem(20_000, 20_000, 30_000)).toContain("same");
    expect(proposalProblem(9_999, 20_000, 30_000)).toContain("half");
    expect(proposalProblem(10_000, 20_000, 30_000)).toBeNull();
    expect(proposalProblem(30_001, 20_000, null)).toContain("one and a half");
    expect(proposalProblem(25_000, 20_000, 24_000)).toContain("peak");
    expect(proposalProblem(Number.NaN, 20_000, null)).not.toBeNull();
    expect(proposalProblem(Number.POSITIVE_INFINITY, 20_000, null)).not.toBeNull();
  });

  it("changes only the off-peak price: peak, windows and deposit stay", () => {
    const next = withOffPeakPrice({ ...PRICING, depositMinor: 5_000 }, 16_000);
    expect(next).toEqual({ ...PRICING, depositMinor: 5_000, hourlyMinor: 16_000 });
  });
});

describe("status and the second-person rule", () => {
  it("a live suggestion past its date reads as expired", () => {
    const now = new Date("2026-11-29T10:00:00Z");
    expect(effectiveStatus("open", new Date("2026-11-29T09:00:00Z"), now)).toBe("expired");
    expect(effectiveStatus("proposed", new Date("2026-11-29T09:00:00Z"), now)).toBe("expired");
    expect(effectiveStatus("applied", new Date("2026-11-29T09:00:00Z"), now)).toBe("applied");
    expect(effectiveStatus("open", new Date("2026-11-30T09:00:00Z"), now)).toBe("open");
    expect(effectiveStatus("tampered", new Date("2026-11-30T09:00:00Z"), now)).toBe("expired");
  });

  it("nobody decides their own proposal, and nobody decides inside a support session", () => {
    expect(deciderProblem("usr_a", "usr_a", false)).toBe("self");
    expect(deciderProblem("usr_b", "usr_a", false)).toBeNull();
    expect(deciderProblem("usr_b", "usr_a", true)).toBe("support");
    // In a support session the actor is the operator: an operator who proposed (never allowed) still can't decide.
    expect(deciderProblem("usr_op", "usr_op", true)).toBe("support");
  });

  it("only a person signed in proposes or decides: an API key and a system job are refused", () => {
    expect(callerProblem({ method: "session_cookie" })).toBeNull();
    expect(callerProblem({ method: "bearer", readOnly: false, purpose: null })).toBeNull();
    expect(callerProblem({ method: "jwt", purpose: "" })).toBeNull();
    expect(callerProblem({ method: "api_key" })).toBe("api_key");
    expect(callerProblem({ method: "api_key", readOnly: true })).toBe("api_key");
    expect(callerProblem({ method: "session_cookie", readOnly: true })).toBe("system");
    expect(callerProblem({ method: "bearer", purpose: "ai.workflow.coach_brief" })).toBe("system");
  });
});

describe("the Assistant's sentence", () => {
  const draft: SuggestionDraft = {
    spaceId: "res_pitch",
    spaceKind: "pitch",
    currency: "AED",
    direction: "lower",
    currentMinor: 20_000,
    suggestedMinor: 16_000,
    changeBps: -2000,
    basis: {
      from: "2026-10-04",
      to: "2026-11-28",
      offPeakAvailableMinutes: 36_960,
      offPeakUsedMinutes: 120,
      offPeakUtilisationBps: 32,
      quietWeekdays: [1, 2],
    },
    profileVersion: 3,
  };

  it("the prompt carries words only: no number, price, currency, name or space name", () => {
    const prompt = suggestionNotePrompt([draft]);
    expect(prompt).toContain("key: s1");
    expect(prompt).toContain("Monday, Tuesday");
    expect(/\d/.test(prompt.replace(/key: s\d+/g, ""))).toBe(false);
    expect(prompt).not.toContain("AED");
    expect(prompt).not.toContain("Pitch 1");
    expect(suggestionNoteSystemPrompt()).toContain("Never write a number in digits or in words");
  });

  it("the prompt gives the use band without a number word or a fraction: every line passes the note filter", () => {
    const bands = [32, 3_000, 9_000].map((offPeakUtilisationBps) =>
      suggestionNotePrompt([{ ...draft, basis: { ...draft.basis, offPeakUtilisationBps } }]),
    );
    expect(bands[0]).toContain("recent off-peak use: very low;");
    expect(bands[1]).toContain("recent off-peak use: low;");
    expect(bands[2]).toContain("recent off-peak use: very high;");
    for (const prompt of bands) {
      expect(prompt).not.toMatch(/fifth|half|quarter|eight|percent/i);
      const words = prompt.replace(/^key: s\d+; /, "");
      expect(cleanNote(words)).toBe(words);
    }
  });

  it("drops a note with a digit, a currency, a percentage, a link or markup", () => {
    expect(cleanNote("Quiet mornings on weekdays: a lower price may fill them.")).toBe(
      "Quiet mornings on weekdays: a lower price may fill them.",
    );
    expect(cleanNote("Cut it to 160 an hour.")).toBeNull();
    expect(cleanNote("Cut it to ١٦٠ an hour.")).toBeNull();
    expect(cleanNote("Lower by a fifth, to AED something.")).toBeNull();
    expect(cleanNote("Lower it by 20%.")).toBeNull();
    expect(cleanNote("Costs less than $ before.")).toBeNull();
    expect(cleanNote("See https://example.test")).toBeNull();
    expect(cleanNote("<b>Lower</b> it")).toBeNull();
    expect(cleanNote("   ")).toBeNull();
    expect(cleanNote("x".repeat(241))).toBeNull();
    expect(cleanNote(42)).toBeNull();
  });

  it("drops a note that states a number in words, a fraction, a multiple or an ordinal", () => {
    for (const note of [
      "Cut the off-peak price by forty percent to fill quiet mornings.",
      "Use is under two fifths, so a cut of two fifths may help.",
      "Halve the off-peak price to fill the quiet hours.",
      "Half the off-peak time is unused.",
      "Lower it by a quarter.",
      "Cut it by a third on weekdays.",
      "Double the off-peak price on busy evenings.",
      "Charge twice as much off-peak.",
      "Triple the off-peak price.",
      "Forty-five quiet hours could be filled.",
      "Only one slot in ten is used.",
      "A cut of a hundred may help.",
      "Thousands of quiet minutes could be filled.",
      "The first hours of the day are quiet.",
      "Cut it by a \uFB01fth.",
      "Cut it by fi\u200Bfty.",
      "Cut it by \u00BD.",
      "Use is in the Ⅻ range.",
    ])
      expect(cleanNote(note), note).toBeNull();
  });

  it("drops a note with percent as a word or a currency name", () => {
    for (const note of [
      "A cut of twenty per cent may help.",
      "Cut it by some percent.",
      "The percentage in use is low.",
      "Lower it by a few basis points.",
      "Halve the off-peak price, about ten dirhams an hour less.",
      "Make it a few riyals cheaper.",
      "Make it a few rials cheaper.",
      "A dinar less an hour may help.",
      "A pound less may help.",
      "Take some dollars off.",
      "Take a euro off.",
      "Take some cents off.",
      "Charge it in sar instead.",
    ])
      expect(cleanNote(note), note).toBeNull();
  });

  it("drops an Arabic note with a number word, a fraction, a percentage or a currency name", () => {
    for (const note of [
      "خفض السعر بنسبة عشرين بالمئة.",
      "اجعل السعر نصف ما هو عليه.",
      "أقل بعشرة دراهم في الساعة.",
      "خفّض السعر خمسة ريالات.",
      "السعر أقل بخمسين درهماً.",
      "ضاعف السعر ضعفين في المساء.",
      "خفض السعر بمقدار الربع.",
      "أقل بدينار واحد.",
      "خفض السعر ١٠٪.",
      "خفض السعر في المئة من الساعات.",
    ])
      expect(cleanNote(note), note).toBeNull();
  });

  it("keeps a plain sentence: a number word is refused as a word, never as part of a longer one", () => {
    for (const note of [
      "Someone often books late on Sundays; a lower off-peak price may fill the gaps.",
      "Off-peak time is mostly unused, so a lower price may suit the quiet hours.",
      "استخدام الملعب منخفض في الصباح، وقد يملؤه سعر أقل.",
    ])
      expect(cleanNote(note), note).toBe(note);
  });

  it("reads notes by key; a bad key, a repeat or bad JSON keeps the fixed sentence", () => {
    const notes = readNotes(
      JSON.stringify({
        notes: [
          { key: "s1", note: "Weekday mornings are quiet." },
          { key: "s1", note: "A second note for the same key." },
          { key: "s9", note: "No such suggestion." },
          { key: "s2", note: "Costs 10." },
        ],
      }),
      2,
    );
    expect([...notes.entries()]).toEqual([[0, "Weekday mornings are quiet."]]);
    expect(readNotes("not json", 1).size).toBe(0);
    expect(readNotes(undefined, 1).size).toBe(0);
    expect(readNotes(JSON.stringify({ notes: "x" }), 1).size).toBe(0);
  });

  it("the fixed sentence names the quiet days and no number", () => {
    expect(templateNote(draft)).toContain("Monday, Tuesday");
    expect(/\d/.test(templateNote(draft))).toBe(false);
    expect(/\d/.test(templateNote({ ...draft, direction: "raise" }))).toBe(false);
  });
});
