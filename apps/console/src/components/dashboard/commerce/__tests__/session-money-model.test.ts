import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  affectedPeople,
  exceptionFacts,
  filterPlayers,
  fundingPrice,
  heldLots,
  holdingSummary,
  namesLine,
  PANEL_KINDS,
  PANEL_RESOLUTIONS,
  reportWindow,
  liveSelection,
  resolutionCost,
  resolutionCostFor,
  sessionFunding,
  sumAmounts,
  sumUnits,
} from "../session-money-model";

const player = (name: string, o: Partial<Parameters<typeof filterPlayers>[0][number]> = {}) => ({
  athleteName: name,
  available: 4,
  reserved: 0,
  expiringSoon: 0,
  openExtras: 0,
  openExceptions: 0,
  ...o,
});

describe("fundingPrice (X15: never the bare minor number)", () => {
  const fmt = (minor: number, currency: string) => `${currency} ${(minor / 100).toFixed(2)}`;
  it("formats with the currency when there is one", () => {
    assert.equal(fundingPrice(4500, "AED", fmt), "AED 45.00");
  });
  it("shows a dash and no amount when the currency is missing", () => {
    assert.equal(fundingPrice(4500, null, fmt), "—");
    assert.equal(fundingPrice(4500, "", fmt), "—");
  });
});

describe("filterPlayers", () => {
  const rows = [
    player("Adam Saleh"),
    player("Sara Khan", { expiringSoon: 2 }),
    player("Omar Ali", { available: 0, openExceptions: 1 }),
  ];
  it("searches the name and keeps one filter", () => {
    assert.deepEqual(
      filterPlayers(rows, " sara ", "all").map((r) => r.athleteName),
      ["Sara Khan"],
    );
    assert.deepEqual(
      filterPlayers(rows, "", "expiring").map((r) => r.athleteName),
      ["Sara Khan"],
    );
    assert.deepEqual(
      filterPlayers(rows, "", "waiting").map((r) => r.athleteName),
      ["Omar Ali"],
    );
    assert.deepEqual(
      filterPlayers(rows, "", "none_left").map((r) => r.athleteName),
      ["Omar Ali"],
    );
    assert.equal(filterPlayers(rows, "", "all").length, 3);
  });
});

const lot = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  source: "pack",
  units: 10,
  available: 6,
  expiresOn: "2026-12-31" as string | null,
  isExpired: false,
  expiringSoon: false,
  ...o,
});

describe("heldLots and holdingSummary", () => {
  it("drops expired and empty lots and sorts soonest expiry first, no expiry last", () => {
    const lots = [
      lot("c", { expiresOn: null }),
      lot("b", { expiresOn: "2026-12-01" }),
      lot("a", { expiresOn: "2026-11-20", expiringSoon: true }),
      lot("x", { isExpired: true }),
      lot("y", { available: 0 }),
    ];
    assert.deepEqual(
      heldLots(lots).map((l) => l.id),
      ["a", "b", "c"],
    );
  });
  it("names the total and the first lot to lapse", () => {
    const s = holdingSummary([lot("a", { expiresOn: null }), lot("b", { available: 3 })]);
    assert.equal(s.left, 9);
    assert.deepEqual(s.next, { on: "2026-12-31", units: 3, source: "pack" });
    assert.equal(holdingSummary([lot("a", { expiresOn: null })]).next, null);
    assert.equal(holdingSummary([]).left, 0);
  });
});

describe("exceptions", () => {
  it("offers what the server accepts for each kind", () => {
    assert.deepEqual(PANEL_RESOLUTIONS.payg_held, ["invoice", "waive"]);
    assert.deepEqual(PANEL_RESOLUTIONS.pack_reversed, ["keep"]);
    assert.deepEqual(PANEL_RESOLUTIONS.payment_pending, ["keep"]);
    assert.equal(new Set(PANEL_KINDS).size, 5);
  });
  it("costs by consequence", () => {
    assert.equal(resolutionCost("invoice"), "money");
    assert.equal(resolutionCost("waive"), "people");
    assert.equal(resolutionCost("release"), "people");
    assert.equal(resolutionCost("keep"), "reversible");
  });
  const rows = [
    {
      kind: "payg_held",
      athleteId: "a1",
      athleteName: "Adam",
      units: 1,
      amount: { amountMinor: 5000, currency: "AED" },
    },
    {
      kind: "payg_held",
      athleteId: "a1",
      athleteName: "Adam",
      units: 1,
      amount: { amountMinor: 2500, currency: "AED" },
    },
    { kind: "payg_held", athleteId: "a2", athleteName: "Sara", units: null, amount: null },
  ];
  it("adds only what was sent, per currency, in minor units", () => {
    assert.deepEqual(sumAmounts(rows), [{ amountMinor: 7500, currency: "AED" }]);
    assert.equal(sumUnits(rows), 2);
    assert.deepEqual(exceptionFacts(rows[2]!), { units: null, amount: null, invoiceId: null });
  });
  it("lists each person once and cuts long name lists", () => {
    assert.deepEqual(affectedPeople(rows), ["Adam", "Sara"]);
    assert.deepEqual(namesLine(["a", "b", "c", "d", "e"]), { shown: ["a", "b", "c"], more: 2 });
    assert.deepEqual(namesLine(["a"]), { shown: ["a"], more: 0 });
  });
});

describe("sessionFunding", () => {
  const bookings = [
    { id: "b1", athleteId: "a1", athleteName: "Sara", status: "booked" as const },
    {
      id: "b2",
      athleteId: "a2",
      athleteName: "Adam",
      status: "booked" as const,
      waitingForPayment: { invoiceId: "inv_1", amountMinor: 4000, currency: "AED" },
    },
    { id: "b3", athleteId: "a3", athleteName: "Omar", status: "cancelled" as const },
    { id: "b4", athleteId: "a4", athleteName: "Lina", status: "booked" as const },
  ];
  const rows = [
    {
      bookingId: "b1",
      sessionId: "ev1",
      source: "credits",
      status: "reserved",
      units: 1,
      amountMinor: null,
      currency: null,
      listMinor: null,
      siblingMinor: 0,
      promotionMinor: 0,
    },
    {
      bookingId: "b4",
      sessionId: "ev1",
      source: "payg",
      status: "reserved",
      units: 0,
      amountMinor: 4000,
      currency: "AED",
      listMinor: 5000,
      siblingMinor: 500,
      promotionMinor: 500,
    },
    {
      bookingId: "b1",
      sessionId: "other",
      source: "allowance",
      status: "consumed",
      units: 1,
      amountMinor: null,
      currency: null,
      listMinor: null,
      siblingMinor: 0,
      promotionMinor: 0,
    },
  ];
  it("matches by booking and session; states what is unknown instead of guessing", () => {
    const out = sessionFunding("ev1", bookings, rows);
    const by = (n: string) => out.find((f) => f.athleteName === n)!;
    assert.equal(by("Sara").state, "reserved");
    assert.equal(by("Lina").state, "payg");
    assert.equal(by("Sara").source, "credits");
    assert.equal(by("Adam").state, "waiting");
    assert.equal(by("Adam").owed?.amountMinor, 4000);
    assert.equal(by("Omar").state, "cancelled");
    assert.equal(by("Lina").discountMinor, 1000);
    assert.equal(by("Lina").listMinor, 5000);
    // No report (loading or refused): unknown, never "no funding recorded" (Y8).
    assert.equal(
      sessionFunding("ev1", bookings, null).find((f) => f.athleteName === "Sara")!.state,
      "unknown",
    );
  });
  it("a report cut short leaves a missing record unknown; a full one says none recorded (Y8)", () => {
    const sara = (rs: typeof rows, complete: boolean) =>
      sessionFunding("ev1", bookings, rs, complete).find((f) => f.athleteName === "Sara")!.state;
    assert.equal(sara([], false), "unknown");
    assert.equal(sara([], true), "unpriced");
  });
  it("green funded only for used allowance or credits; held, reserved and pay as you go never read as funded (N3)", () => {
    const one = (status: string, source = "credits") =>
      sessionFunding("ev1", bookings, [{ ...rows[0]!, status, source }]).find(
        (f) => f.athleteName === "Sara",
      )!.state;
    assert.equal(one("consumed"), "funded");
    assert.equal(one("consumed", "allowance"), "funded");
    assert.equal(one("held"), "reserved");
    assert.equal(one("reserved", "allowance"), "reserved");
    for (const s of ["held", "reserved", "consumed"]) assert.equal(one(s, "payg"), "payg", s);
    assert.equal(one("forfeited"), "forfeited");
    assert.equal(one("forfeited", "payg"), "forfeited");
    assert.equal(one("released"), "released");
    assert.equal(one("expired"), "released");
    assert.equal(one("something-new"), "unknown");
  });
  it("sorts by name", () => {
    assert.deepEqual(
      sessionFunding("ev1", bookings, rows).map((f) => f.athleteName),
      ["Adam", "Lina", "Omar", "Sara"],
    );
  });
});

describe("reportWindow", () => {
  it("covers the day and one either side", () => {
    assert.deepEqual(reportWindow("2026-11-20T16:00:00.000Z"), {
      from: "2026-11-19",
      to: "2026-11-21",
    });
  });

  it("is null for a start that is not a date", () => {
    assert.equal(reportWindow("not a date"), null);
  });
});

describe("answer costs and selection", () => {
  it("names what waive and keep really do", () => {
    assert.equal(resolutionCostFor("payg_held", "waive"), "writeOff");
    assert.equal(resolutionCostFor("pack_reversed", "keep"), "closes");
    assert.equal(resolutionCostFor("payment_pending", "keep"), "closes");
    assert.equal(resolutionCostFor("attendance_conflict", "keep"), "reversible");
    assert.equal(resolutionCostFor("payg_held", "invoice"), "money");
  });
  it("keeps only the selected ids still on the list", () => {
    assert.deepEqual(
      liveSelection(new Set(["a", "gone", "c"]), [{ id: "a" }, { id: "b" }, { id: "c" }]),
      ["a", "c"],
    );
  });
});
