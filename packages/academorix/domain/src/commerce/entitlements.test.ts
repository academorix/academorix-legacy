import { describe, expect, it } from "vitest";

import {
  academyCancelOutcome,
  attendanceOutcome,
  cancellationDeadline,
  cancellationOutcome,
  DEFAULT_BOOKING_POLICY,
  holdExpiresAt,
} from "./booking-policy";
import {
  assertUnitsBalanced,
  carryoverUnits,
  chooseFunding,
  EntitlementError,
  grantBalances,
  prorateUnits,
  reverseEntries,
  unitMoves,
  type FundingGrant,
  type FundingRequest,
} from "./entitlements";
import {
  ANY_ELIGIBILITY,
  creditCost,
  eligible,
  resolveRate,
  versionInEffect,
  type RateSelector,
  type SessionFacts,
} from "./price-book";

const session: SessionFacts = {
  kind: "training",
  scopePath: "acad.dubai.u12",
  resourceIds: ["res_pitch1"],
  coachIds: ["stf_omar"],
  date: "2026-11-10", // a Tuesday
  athleteDob: "2015-03-01",
};

const sel = (s: Partial<RateSelector>): RateSelector => ({
  kind: null,
  scopePath: null,
  resourceId: null,
  coachId: null,
  ...s,
});

describe("price book", () => {
  const v = (id: string, version: number, from: string, until: string | null = null) => ({
    id,
    version,
    effectiveFrom: from,
    effectiveUntil: until,
  });

  it("picks the latest version in effect; a scheduled one waits; until is exclusive", () => {
    const rows = [
      v("a", 1, "2026-01-01"),
      v("b", 2, "2026-12-01"),
      v("c", 3, "2026-06-01", "2026-07-01"),
    ];
    expect(versionInEffect(rows, "2026-11-10")?.id).toBe("a");
    expect(versionInEffect(rows, "2026-06-15")?.id).toBe("c");
    expect(versionInEffect(rows, "2026-07-01")?.id).toBe("a");
    expect(versionInEffect(rows, "2026-12-01")?.id).toBe("b");
    expect(versionInEffect(rows, "2025-12-31")).toBeNull();
    expect(
      versionInEffect([v("x", 1, "2026-01-01"), v("y", 2, "2026-01-01")], "2026-02-01")?.id,
    ).toBe("y");
  });

  it("resolves the most specific rate: coach > venue > programme > kind > default", () => {
    const rules = [
      { id: "default", selector: sel({}) },
      { id: "kind", selector: sel({ kind: "training" }) },
      { id: "prog", selector: sel({ scopePath: "acad.dubai" }) },
      { id: "prog-deep", selector: sel({ scopePath: "acad.dubai.u12" }) },
      { id: "venue", selector: sel({ resourceId: "res_pitch1" }) },
      { id: "coach", selector: sel({ coachId: "stf_omar" }) },
      { id: "other-coach", selector: sel({ coachId: "stf_x" }) },
    ];
    expect(resolveRate(rules, session)?.id).toBe("coach");
    expect(resolveRate(rules.slice(0, 5), session)?.id).toBe("venue");
    expect(resolveRate(rules.slice(0, 4), session)?.id).toBe("prog-deep");
    expect(resolveRate(rules.slice(0, 2), session)?.id).toBe("kind");
    expect(
      resolveRate(
        [
          { id: "b", selector: sel({}) },
          { id: "a", selector: sel({}) },
        ],
        session,
      )?.id,
    ).toBe("a");
    expect(resolveRate([{ id: "x", selector: sel({ kind: "camp" }) }], session)).toBeNull();
  });

  it("credit cost defaults to one unit", () => {
    expect(creditCost([], session)).toBe(1);
    expect(creditCost([{ id: "r", selector: sel({ kind: "training" }), units: 2 }], session)).toBe(
      2,
    );
  });

  it("checks eligibility by kind, programme subtree, weekday and age band", () => {
    expect(eligible(ANY_ELIGIBILITY, session)).toBe(true);
    expect(eligible({ ...ANY_ELIGIBILITY, scopePaths: ["acad.dubai"] }, session)).toBe(true);
    expect(eligible({ ...ANY_ELIGIBILITY, scopePaths: ["acad.dub"] }, session)).toBe(false);
    expect(eligible({ ...ANY_ELIGIBILITY, kinds: ["camp"] }, session)).toBe(false);
    expect(eligible({ ...ANY_ELIGIBILITY, weekdays: [2] }, session)).toBe(true);
    expect(eligible({ ...ANY_ELIGIBILITY, weekdays: [6] }, session)).toBe(false);
    expect(eligible({ ...ANY_ELIGIBILITY, minAge: 11, maxAge: 12 }, session)).toBe(true);
    expect(eligible({ ...ANY_ELIGIBILITY, maxAge: 10 }, session)).toBe(false);
    expect(eligible({ ...ANY_ELIGIBILITY, minAge: 5 }, { ...session, athleteDob: null })).toBe(
      false,
    );
  });
});

const grant = (g: Partial<FundingGrant> & { id: string }): FundingGrant => ({
  source: "pack",
  validFrom: "2026-10-01",
  expiresOn: "2026-12-31",
  grantedAt: "2026-10-01T08:00:00.000Z",
  eligibility: ANY_ELIGIBILITY,
  available: 5,
  ...g,
});

const req = (r: Partial<FundingRequest>): FundingRequest => ({
  session,
  grants: [],
  creditUnits: 1,
  payg: { rateId: "rate_1", amountMinor: 18_000, currency: "AED" },
  paygAllowed: true,
  parentOverride: false,
  ...r,
});

describe("chooseFunding", () => {
  const allowance = grant({
    id: "alw",
    source: "allowance",
    validFrom: "2026-11-01",
    expiresOn: "2026-11-30",
  });

  it("uses the allowance first, then the earliest-expiring lot, then PAYG", () => {
    const lateLot = grant({ id: "late", expiresOn: "2027-01-31" });
    const soonLot = grant({ id: "soon", expiresOn: "2026-11-20" });
    const noExpiry = grant({ id: "forever", expiresOn: null });
    expect(chooseFunding(req({ grants: [lateLot, allowance, soonLot] }))).toMatchObject({
      source: "allowance",
      draws: [{ grantId: "alw", units: 1 }],
    });
    expect(chooseFunding(req({ grants: [noExpiry, lateLot, soonLot] }))).toMatchObject({
      source: "credits",
      draws: [{ grantId: "soon", units: 1 }],
    });
    expect(chooseFunding(req({ grants: [{ ...allowance, available: 0 }] }))).toMatchObject({
      source: "payg",
      amountMinor: 18_000,
    });
  });

  it("skips expired, not-yet-valid, ineligible and frozen grants", () => {
    const grants = [
      grant({ id: "expired", expiresOn: "2026-11-09" }),
      grant({ id: "future", validFrom: "2026-11-11" }),
      grant({ id: "camp-only", eligibility: { ...ANY_ELIGIBILITY, kinds: ["camp"] } }),
      { ...allowance, frozen: true },
    ];
    expect(chooseFunding(req({ grants })).source).toBe("payg");
    expect(chooseFunding(req({ grants, paygAllowed: false }))).toEqual({
      source: "none",
      reason: "payg_not_allowed",
    });
    expect(chooseFunding(req({ grants, payg: null }))).toEqual({
      source: "none",
      reason: "no_eligible_source",
    });
  });

  it("draws a multi-credit session from one lot where possible, else across lots in order", () => {
    const a = grant({ id: "a", expiresOn: "2026-11-15", available: 1 });
    const b = grant({ id: "b", expiresOn: "2026-11-20", available: 2 });
    expect(chooseFunding(req({ grants: [a, b], creditUnits: 2 }))).toMatchObject({
      draws: [{ grantId: "b", units: 2 }],
    });
    expect(
      chooseFunding(req({ grants: [a, { ...b, available: 1 }], creditUnits: 2 })),
    ).toMatchObject({
      draws: [
        { grantId: "a", units: 1 },
        { grantId: "b", units: 1 },
      ],
    });
    expect(chooseFunding(req({ grants: [a], creditUnits: 2 })).source).toBe("payg");
  });

  it("breaks an expiry tie by the oldest grant, then the id", () => {
    const x = grant({ id: "x", grantedAt: "2026-10-02T00:00:00.000Z" });
    const y = grant({ id: "y", grantedAt: "2026-10-01T00:00:00.000Z" });
    const z = grant({ id: "z", grantedAt: "2026-10-01T00:00:00.000Z" });
    expect(chooseFunding(req({ grants: [x, z, y] }))).toMatchObject({
      draws: [{ grantId: "y", units: 1 }],
    });
  });

  it("honours the parent's pick only with parentOverride and an eligible source", () => {
    const lot = grant({ id: "lot" });
    const grants = [allowance, lot];
    expect(chooseFunding(req({ grants, prefer: "lot" })).source).toBe("allowance");
    expect(chooseFunding(req({ grants, prefer: "lot", parentOverride: true }))).toMatchObject({
      source: "credits",
      draws: [{ grantId: "lot", units: 1 }],
      override: true,
    });
    expect(chooseFunding(req({ grants, prefer: "payg", parentOverride: true }))).toMatchObject({
      source: "payg",
      override: true,
    });
    expect(chooseFunding(req({ grants, prefer: "unknown", parentOverride: true }))).toMatchObject({
      source: "allowance",
      override: false,
    });
  });

  it("refuses a zero-unit session", () => {
    expect(() => chooseFunding(req({ creditUnits: 0 }))).toThrow(EntitlementError);
  });
});

describe("unit ledger", () => {
  it("moves balance to zero and derives balances by summing (AC-01: 8 of 8 → 0 left)", () => {
    const txns = [
      unitMoves.grant("g", 8),
      ...Array.from({ length: 8 }, () => unitMoves.reserve("g", 1)),
      ...Array.from({ length: 8 }, () => unitMoves.consume("g", 1)),
    ];
    for (const t of txns) assertUnitsBalanced(t);
    expect(grantBalances(txns.flat()).get("g")).toEqual({
      available: 0,
      reserved: 0,
      consumed: 8,
      forfeited: 0,
      expired: 0,
    });
  });

  it("a correction reverses with a compensating txn, never an edit (AC-14)", () => {
    const consume = unitMoves.consume_direct("g", 1);
    const all = [...unitMoves.grant("g", 2), ...consume, ...reverseEntries(consume)];
    expect(grantBalances(all).get("g")).toMatchObject({ available: 2, consumed: 0 });
  });

  it("rejects unbalanced or fractional txns", () => {
    expect(() => assertUnitsBalanced([{ grantId: "g", bucket: "available", units: 1 }])).toThrow(
      EntitlementError,
    );
    expect(() => assertUnitsBalanced([])).toThrow(EntitlementError);
    expect(() => unitMoves.reserve("g", 0.5)).toThrow(EntitlementError);
  });

  it("prorates allowance units down for a mid-cycle start, or grants all", () => {
    expect(prorateUnits(13, "2026-11-01", "2026-11-30", "2026-11-16")).toBe(6);
    expect(prorateUnits(13, "2026-11-01", "2026-11-30", "2026-11-01")).toBe(13);
    expect(prorateUnits(13, "2026-11-01", "2026-11-30", "2026-11-16", true)).toBe(13);
    expect(carryoverUnits(5, 2)).toBe(2);
    expect(carryoverUnits(5, 0)).toBe(0);
  });
});

describe("booking policy", () => {
  const p = DEFAULT_BOOKING_POLICY;
  const start = "2026-11-10T16:00:00.000Z";

  it("locks the deadline 24 h before the start and holds 10 minutes", () => {
    expect(cancellationDeadline(start, p)).toBe("2026-11-09T16:00:00.000Z");
    expect(holdExpiresAt("2026-11-01T10:00:00.000Z", p)).toBe("2026-11-01T10:10:00.000Z");
  });

  it("releases before the deadline and forfeits after; never a second charge (AC-05, AC-07)", () => {
    const d = cancellationDeadline(start, p);
    expect(cancellationOutcome(d, "2026-11-09T15:59:00.000Z", p)).toEqual({
      late: false,
      units: "release",
      money: "refund",
    });
    expect(cancellationOutcome(d, "2026-11-09T16:01:00.000Z", p)).toEqual({
      late: true,
      units: "forfeit",
      money: "keep",
    });
    expect(
      cancellationOutcome(d, "2026-11-10T00:00:00.000Z", { ...p, lateCancel: "release" }),
    ).toEqual({
      late: true,
      units: "release",
      money: "refund",
    });
  });

  it("maps a mark to the unit outcome", () => {
    expect(attendanceOutcome("present", true, p)).toBe("consume");
    expect(attendanceOutcome("late", false, p)).toBe("consume_direct");
    expect(attendanceOutcome("absent", true, p)).toBe("forfeit");
    expect(attendanceOutcome("excused", true, p)).toBe("release");
    expect(attendanceOutcome("absent", false, p)).toBe("none");
  });

  it("an academy cancellation releases and adds a make-up lot or a refund per policy", () => {
    expect(academyCancelOutcome(p)).toEqual({ release: true, makeUp: true, refund: false });
    expect(academyCancelOutcome({ ...p, academyCancel: "refund" })).toEqual({
      release: true,
      makeUp: false,
      refund: true,
    });
  });
});
