import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FacilitiesList, FacilityView, HireExtraView, HireTermsView } from "@academorix/api";
import {
  DEFAULT_OPENING_HOURS,
  DEFAULT_PUBLIC_RULES,
  validateTerms,
  type FacilityPricing,
  type ResourceKind,
} from "@academorix/domain";

import {
  endingGroups,
  extraTextOf,
  HIRE_TABS,
  hireSpaceRows,
  isHireableKind,
  NEW_TERMS,
  offeredOn,
  priceChanges,
  priceSheetRows,
  priceTextOf,
  readExtra,
  readPrice,
  readTerms,
  termsChanged,
  termsTextOf,
  wholeNumber,
  type PriceSheetRow,
  type TermsText,
} from "../hire-settings-model";

// --- fixtures (fictional spaces of a sample academy) -----------------------------------------------

const PEAK: FacilityPricing = {
  currency: "AED",
  hourlyMinor: 15_000,
  peakHourlyMinor: 20_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4], from: "17:00", to: "22:00" }],
  depositMinor: 30_000,
};
const FLAT: FacilityPricing = {
  currency: "AED",
  hourlyMinor: 16_000,
  peakHourlyMinor: null,
  peak: [],
};

function facility(
  id: string,
  name: string,
  kind: ResourceKind,
  pricing: FacilityPricing | null,
  opts: {
    own?: FacilityPricing | null;
    from?: string | null;
    version?: number;
    branch?: string;
  } = {},
): FacilityView {
  const branch = opts.branch ?? "scp_downtown";
  return {
    resource: {
      id,
      kind,
      name,
      branchScopeId: branch,
      parentId: null,
      capacity: null,
      shared: false,
      staffId: null,
      sportKeys: [],
      order: 0,
    },
    label: `Downtown Sports Park · ${name}`,
    branchName: "Downtown Sports Park",
    timeZone: "Asia/Dubai",
    depth: kind === "venue" ? 0 : 1,
    childIds: [],
    profile: {
      resourceId: id,
      openingHours: null,
      pricing: opts.own === undefined ? pricing : opts.own,
      publicBooking: DEFAULT_PUBLIC_RULES,
      notes: null,
      version: opts.version ?? 3,
    },
    hours: DEFAULT_OPENING_HOURS,
    hoursFrom: null,
    pricing,
    pricingFrom: pricing ? (opts.from === undefined ? id : opts.from) : null,
    blocks: [],
    upcomingBookings: 0,
  };
}

function terms(
  spaceId: string,
  spaceName: string,
  over: Partial<HireTermsView> = {},
): HireTermsView {
  return {
    spaceId,
    spaceName,
    spaceKind: "pitch",
    ending: "book_pay",
    minMinutes: 60,
    maxMinutes: null,
    leadMinHours: 24,
    leadMaxDays: 60,
    version: 2,
    updatedAt: "2026-11-13T08:00:00.000Z",
    canManage: true,
    ...over,
  };
}

const LIST: Pick<FacilitiesList, "facilities" | "branches" | "can"> = {
  facilities: [
    facility("res_venue", "Downtown Sports Park", "venue", null),
    facility("res_pitch1", "Pitch 1", "pitch", PEAK),
    facility("res_pitch2", "Pitch 2", "pitch", FLAT),
    facility("res_dojo", "Dojo", "hall", null),
    facility("res_coach", "Omar Haddad", "coach", null),
  ],
  branches: [
    {
      scopeId: "scp_downtown",
      name: "Downtown Sports Park",
      currency: "AED",
      timeZone: "Asia/Dubai",
      location: null,
    },
  ],
  can: { manage: true, book: true },
};

// --- spaces -----------------------------------------------------------------------------------------

describe("hire spaces", () => {
  it("has the five tabs in the board's order", () => {
    assert.deepEqual([...HIRE_TABS], ["spaces", "prices", "extras", "rules", "endings"]);
  });

  it("lists only the kinds the server hires out (never the venue or a coach lane)", () => {
    const rows = hireSpaceRows(LIST, [], "AED");
    assert.deepEqual(
      rows.map((r) => r.name),
      ["Pitch 1", "Pitch 2", "Dojo"],
    );
    assert.equal(isHireableKind("venue"), false);
    assert.equal(isHireableKind("coach"), false);
    assert.equal(isHireableKind("pool"), true);
  });

  it("joins each space to its terms; no terms means not for hire", () => {
    const rows = hireSpaceRows(LIST, [terms("res_pitch2", "Pitch 2", { ending: "quote" })], "AED");
    assert.equal(rows.find((r) => r.id === "res_pitch2")?.terms?.ending, "quote");
    assert.equal(rows.find((r) => r.id === "res_pitch1")?.terms, null);
  });

  it("takes who may change a row from the server: the row's canManage, else the list's", () => {
    const readOnlyList = { ...LIST, can: { manage: false, book: false } };
    const rows = hireSpaceRows(
      readOnlyList,
      [terms("res_pitch1", "Pitch 1", { canManage: true })],
      "AED",
    );
    assert.equal(rows.find((r) => r.id === "res_pitch1")?.canManage, true);
    assert.equal(rows.find((r) => r.id === "res_pitch2")?.canManage, false);
  });

  it("keeps a space for hire the list does not hold, with the fallback currency", () => {
    const rows = hireSpaceRows(LIST, [terms("res_far", "Court 9", { spaceKind: "court" })], "OMR");
    const far = rows.find((r) => r.id === "res_far");
    assert.equal(far?.facility, null);
    assert.equal(far?.kind, "court");
    assert.equal(far?.currency, "OMR");
  });

  it("uses the branch currency for a space with no price yet", () => {
    const rows = hireSpaceRows(LIST, [], "USD");
    assert.equal(rows.find((r) => r.id === "res_dojo")?.currency, "AED");
  });

  it("answers no rows before the data arrives", () => {
    assert.deepEqual(hireSpaceRows(undefined, undefined, "AED"), []);
  });
});

describe("the three endings", () => {
  it("groups spaces by ending, every ending present", () => {
    const g = endingGroups([
      terms("a", "Pitch 2"),
      terms("b", "Padel 1"),
      terms("c", "Pitch 1", { ending: "quote" }),
      terms("d", "Tennis court", { ending: "contact" }),
    ]);
    assert.deepEqual(
      g.book_pay.map((x) => x.spaceName),
      ["Pitch 2", "Padel 1"],
    );
    assert.equal(g.quote.length, 1);
    assert.equal(g.contact.length, 1);
    assert.deepEqual(endingGroups(undefined), { book_pay: [], quote: [], contact: [] });
  });
});

// --- terms ------------------------------------------------------------------------------------------

describe("the terms form", () => {
  const ok: TermsText = { ...NEW_TERMS };

  it("starts a new space at pay now, an hour, a day to sixty days ahead, and the domain rule agrees", () => {
    const r = readTerms(ok);
    assert.ok(r.terms);
    assert.equal(validateTerms(r.terms), null);
    assert.equal(r.terms.maxMinutes, undefined);
  });

  it("reads saved terms back into the form, and an empty longest hire means none", () => {
    const text = termsTextOf(terms("x", "Pitch 1", { maxMinutes: 180, ending: "contact" }));
    assert.equal(text.maxMinutes, "180");
    assert.equal(text.ending, "contact");
    assert.equal(termsTextOf(terms("x", "Pitch 1")).maxMinutes, "");
  });

  it("needs whole quarter hours for the shortest hire", () => {
    for (const bad of ["0", "10", "50", "1441", "1.5", "-15", "", "an hour"])
      assert.equal(
        readTerms({ ...ok, minMinutes: bad }).problems.minMinutes,
        "console.facilities.hire.problem.minMinutes",
        bad,
      );
    assert.equal(readTerms({ ...ok, minMinutes: "90" }).problems.minMinutes, undefined);
  });

  it("refuses a longest hire under the shortest, past a day, or off the quarter hour", () => {
    assert.equal(
      readTerms({ ...ok, minMinutes: "120", maxMinutes: "60" }).problems.maxMinutes,
      "console.facilities.hire.problem.maxBelowMin",
    );
    assert.equal(
      readTerms({ ...ok, maxMinutes: "1500" }).problems.maxMinutes,
      "console.facilities.hire.problem.maxMinutes",
    );
    assert.equal(
      readTerms({ ...ok, maxMinutes: "70" }).problems.maxMinutes,
      "console.facilities.hire.problem.maxMinutes",
    );
    const r = readTerms({ ...ok, maxMinutes: " 240 " });
    assert.equal(r.terms?.maxMinutes, 240);
  });

  it("needs the booking window to end after it starts", () => {
    assert.equal(
      readTerms({ ...ok, leadMinHours: "48", leadMaxDays: "2" }).problems.leadMaxDays,
      "console.facilities.hire.problem.leadOrder",
    );
    assert.equal(
      readTerms({ ...ok, leadMaxDays: "0" }).problems.leadMaxDays,
      "console.facilities.hire.problem.leadMaxDays",
    );
    assert.equal(
      readTerms({ ...ok, leadMaxDays: "367" }).problems.leadMaxDays,
      "console.facilities.hire.problem.leadMaxDays",
    );
    assert.equal(
      readTerms({ ...ok, leadMinHours: "9000" }).problems.leadMinHours,
      "console.facilities.hire.problem.leadMinHours",
    );
    assert.ok(readTerms({ ...ok, leadMinHours: "0", leadMaxDays: "1" }).terms);
  });

  it("everything it accepts, the server's rule accepts too", () => {
    for (const min of ["15", "60", "1440"])
      for (const max of ["", "1440"])
        for (const lead of ["0", "24", "200"])
          for (const days of ["1", "30", "366"]) {
            const r = readTerms({
              ending: "quote",
              minMinutes: min,
              maxMinutes: max,
              leadMinHours: lead,
              leadMaxDays: days,
            });
            if (r.terms) assert.equal(validateTerms(r.terms), null);
          }
  });

  it("says when the form differs from the saved terms; a new space is always a change", () => {
    const saved = terms("x", "Pitch 1");
    assert.equal(termsChanged(saved, termsTextOf(saved)), false);
    assert.equal(termsChanged(saved, { ...termsTextOf(saved), ending: "quote" }), true);
    assert.equal(termsChanged(saved, { ...termsTextOf(saved), leadMaxDays: "30" }), true);
    assert.equal(termsChanged(null, NEW_TERMS), true);
  });

  it("reads whole numbers only", () => {
    assert.equal(wholeNumber(" 45 "), 45);
    assert.equal(wholeNumber("4.5"), null);
    assert.equal(wholeNumber("1e3"), null);
    assert.equal(wholeNumber(""), null);
  });
});

// --- prices -----------------------------------------------------------------------------------------

describe("the prices sheet", () => {
  it("shows prices as text in the currency's decimals, empty where there is none", () => {
    assert.deepEqual(priceTextOf(PEAK, "AED"), {
      offPeak: "150.00",
      peak: "200.00",
      deposit: "300.00",
    });
    assert.deepEqual(priceTextOf(FLAT, "AED"), { offPeak: "160.00", peak: "", deposit: "" });
    assert.deepEqual(priceTextOf(null, "AED"), { offPeak: "", peak: "", deposit: "" });
    assert.equal(
      priceTextOf({ ...FLAT, currency: "KWD", hourlyMinor: 12_500 }, "AED").offPeak,
      "12.500",
    );
  });

  it("reads money as integer minor units and keeps the peak windows", () => {
    const r = readPrice(PEAK, "AED", { offPeak: "160", peak: "210.50", deposit: "" });
    assert.ok(r.pricing);
    assert.equal(r.pricing.hourlyMinor, 16_000);
    assert.equal(r.pricing.peakHourlyMinor, 21_050);
    assert.equal(r.pricing.depositMinor, undefined);
    assert.deepEqual(r.pricing.peak, PEAK.peak);
  });

  it("refuses off-peak above peak, a bad amount, and a peak price with no peak hours", () => {
    assert.equal(
      readPrice(PEAK, "AED", { offPeak: "250", peak: "200", deposit: "" }).problems.offPeak,
      "console.facilities.hire.problem.offPeakAbovePeak",
    );
    assert.equal(
      readPrice(PEAK, "AED", { offPeak: "1.234", peak: "200", deposit: "" }).problems.offPeak,
      "console.facilities.hire.problem.money",
    );
    assert.equal(
      readPrice(FLAT, "AED", { offPeak: "100", peak: "200", deposit: "" }).problems.peak,
      "console.facilities.hire.problem.peakNeedsHours",
    );
    assert.equal(
      readPrice(PEAK, "AED", { offPeak: "100", peak: "", deposit: "" }).problems.peak,
      "console.facilities.hire.problem.peakRequired",
    );
    assert.equal(
      readPrice(FLAT, "AED", { offPeak: "100", peak: "", deposit: "-5" }).problems.deposit,
      "console.facilities.hire.problem.money",
    );
  });

  it("gives a space with no price yet the branch currency and no peak", () => {
    const r = readPrice(null, "SAR", { offPeak: "90", peak: "", deposit: "50" });
    assert.deepEqual(r.pricing, {
      currency: "SAR",
      hourlyMinor: 9_000,
      peakHourlyMinor: null,
      peak: [],
      depositMinor: 5_000,
    });
  });

  const rows: PriceSheetRow[] = priceSheetRows(hireSpaceRows(LIST, [], "AED"));

  it("has one row per listed hireable space, with its version and own price for Undo", () => {
    assert.deepEqual(
      rows.map((r) => [r.name, r.version]),
      [
        ["Pitch 1", 3],
        ["Pitch 2", 3],
        ["Dojo", 3],
      ],
    );
    const inherited = priceSheetRows(
      hireSpaceRows(
        {
          ...LIST,
          facilities: [
            facility("res_half", "Pitch 1, half A", "pitch", PEAK, {
              own: null,
              from: "res_pitch1",
            }),
          ],
        },
        [],
        "AED",
      ),
    );
    assert.equal(inherited[0]?.own, null);
    assert.equal(inherited[0]?.current, PEAK);
  });

  it("counts only cells that change, and holds back rows that cannot be saved", () => {
    const { changes, problems, cells } = priceChanges(rows, {
      res_pitch1: { offPeak: "160.00", peak: "200.00", deposit: "300.00" },
      res_pitch2: { offPeak: "160", peak: "", deposit: "" },
      res_dojo: { offPeak: "abc", peak: "", deposit: "" },
    });
    assert.equal(changes.length, 1);
    assert.deepEqual(changes[0]?.fields, ["offPeak"]);
    assert.equal(changes[0]?.row.id, "res_pitch1");
    assert.equal(cells, 1);
    assert.deepEqual(Object.keys(problems), ["res_dojo"]);
  });

  it("a first price on a space counts its off-peak (and deposit when set) as changed", () => {
    const { changes, cells } = priceChanges(rows, {
      res_dojo: { offPeak: "120", peak: "", deposit: "200" },
    });
    assert.deepEqual(changes[0]?.fields, ["offPeak", "deposit"]);
    assert.equal(cells, 2);
  });
});

// --- extras -----------------------------------------------------------------------------------------

describe("the extra form", () => {
  const extra: HireExtraView = {
    id: "hxt_lights",
    name: "Floodlights",
    kind: "lights",
    priceMinor: 6_000,
    unit: "hour",
    spaceIds: ["res_pitch1", "res_pitch2"],
    active: true,
    version: 4,
    updatedAt: "2026-11-13T08:00:00.000Z",
    canManage: true,
  };

  it("starts a new extra empty, as equipment a booking, offered everywhere", () => {
    assert.deepEqual(extraTextOf(null, "AED"), {
      name: "",
      kind: "equipment",
      price: "",
      unit: "booking",
      spaceIds: [],
    });
  });

  it("reads an extra back and sends it as minor units, spaces without repeats", () => {
    const text = extraTextOf(extra, "AED");
    assert.equal(text.price, "60.00");
    const r = readExtra(
      { ...text, name: "  Floodlights  ", spaceIds: ["res_pitch1", "res_pitch1"] },
      "AED",
    );
    assert.deepEqual(r.draft, {
      name: "Floodlights",
      kind: "lights",
      priceMinor: 6_000,
      unit: "hour",
      spaceIds: ["res_pitch1"],
    });
  });

  it("needs a name of 1 to 80 characters and a price from 0 to 100,000.00", () => {
    const base = extraTextOf(extra, "AED");
    assert.equal(
      readExtra({ ...base, name: "  " }, "AED").problems.name,
      "console.facilities.hire.problem.extraName",
    );
    assert.equal(
      readExtra({ ...base, name: "x".repeat(81) }, "AED").problems.name,
      "console.facilities.hire.problem.extraName",
    );
    assert.equal(
      readExtra({ ...base, price: "100000.01" }, "AED").problems.price,
      "console.facilities.hire.problem.extraPrice",
    );
    assert.equal(
      readExtra({ ...base, price: "12.345" }, "AED").problems.price,
      "console.facilities.hire.problem.extraPrice",
    );
    assert.equal(readExtra({ ...base, price: "0" }, "AED").draft?.priceMinor, 0);
  });

  it("names the spaces an extra is offered on, in the sheet's order", () => {
    const names = offeredOn(extra, [
      { id: "res_pitch2", name: "Pitch 2" },
      { id: "res_dojo", name: "Dojo" },
      { id: "res_pitch1", name: "Pitch 1" },
    ]);
    assert.deepEqual(names, ["Pitch 2", "Pitch 1"]);
  });
});
