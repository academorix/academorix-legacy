import { describe, expect, it } from "vitest";

import {
  checkAuthorizationInput,
  checkUnitAdjustment,
  checkUnitException,
  extraDecisionBlocker,
  extraTreatment,
  type ExtraAuthorization,
} from "./session-extras";
import {
  DEFAULT_BOOKING_POLICY,
  paygBookingAllowed,
  paygInvoiceMoment,
  paygMoneyOnCancel,
} from "./booking-policy";
import {
  deferRevenueEntries,
  deferredBreakageEntries,
  deferredShare,
  recogniseRevenueEntries,
  reverseRecognitionEntries,
  assertBalanced,
} from "./ledger";

const standing = (over: Partial<ExtraAuthorization> = {}): ExtraAuthorization => ({
  id: "a1",
  scope: "standing",
  eventId: null,
  maxPerMonth: null,
  capMinor: null,
  revokedAt: null,
  usedCount: 0,
  usedMinor: 0,
  ...over,
});

describe("extraTreatment (AC-02, AC-03)", () => {
  const base = { payerKnown: true, amountMinor: 5000, eventId: "e1" };

  it("charges nothing without an authorization on record", () => {
    expect(extraTreatment({ ...base, mode: "preauthorized", authorizations: [] })).toEqual({
      status: "pending_authorization",
      flag: null,
      authorizationId: null,
    });
  });

  it("invoices at once when a standing authorization covers it", () => {
    expect(
      extraTreatment({ ...base, mode: "preauthorized", authorizations: [standing()] }),
    ).toEqual({
      status: "invoiced",
      flag: null,
      authorizationId: "a1",
    });
  });

  it("a session authorization covers only its own session", () => {
    const a = standing({ scope: "session", eventId: "e2" });
    expect(extraTreatment({ ...base, mode: "preauthorized", authorizations: [a] }).status).toBe(
      "pending_authorization",
    );
    expect(
      extraTreatment({ ...base, mode: "preauthorized", authorizations: [{ ...a, eventId: "e1" }] })
        .status,
    ).toBe("invoiced");
  });

  it("respects the monthly count and the money cap, and a revoked one covers nothing", () => {
    const run = (a: ExtraAuthorization) =>
      extraTreatment({ ...base, mode: "preauthorized", authorizations: [a] }).status;
    expect(run(standing({ maxPerMonth: 2, usedCount: 2 }))).toBe("pending_authorization");
    expect(run(standing({ capMinor: 8000, usedMinor: 4000 }))).toBe("pending_authorization");
    expect(run(standing({ capMinor: 9000, usedMinor: 4000 }))).toBe("invoiced");
    expect(run(standing({ revokedAt: "2026-11-01T00:00:00.000Z" }))).toBe("pending_authorization");
  });

  it("review waits for staff; strict flags a policy breach; no payer always waits", () => {
    expect(extraTreatment({ ...base, mode: "review", authorizations: [] }).status).toBe(
      "pending_review",
    );
    expect(extraTreatment({ ...base, mode: "strict", authorizations: [standing()] })).toMatchObject(
      { status: "pending_review", flag: "policy_breach" },
    );
    expect(
      extraTreatment({
        ...base,
        payerKnown: false,
        mode: "preauthorized",
        authorizations: [standing()],
      }),
    ).toMatchObject({ status: "pending_review", flag: "no_payer" });
  });

  it("a covered extra with no price waits for staff to enter one", () => {
    expect(
      extraTreatment({
        ...base,
        amountMinor: null,
        mode: "preauthorized",
        authorizations: [standing()],
      }),
    ).toMatchObject({ status: "pending_review", flag: "no_price", authorizationId: "a1" });
  });
});

describe("extra decisions and authorization input", () => {
  it("only open extras are approved or waived; a charged one is never voided here", () => {
    expect(extraDecisionBlocker("pending_review", "approve")).toBeNull();
    expect(extraDecisionBlocker("invoiced", "approve")).toMatch(/already invoiced/);
    expect(extraDecisionBlocker("waived", "waive")).toMatch(/already waived/);
    expect(extraDecisionBlocker("invoiced", "void")).toBeNull();
    expect(extraDecisionBlocker("charged", "void")).toMatch(/refunded/);
  });

  it("validates the authorization a payer gives", () => {
    const ok = {
      scope: "standing",
      maxPerMonth: 2,
      capMinor: 20000,
      consentVersion: "extras-2026-11",
    };
    expect(checkAuthorizationInput(ok)).toBeNull();
    expect(checkAuthorizationInput({ ...ok, consentVersion: "" })).toMatch(/consent/);
    expect(checkAuthorizationInput({ ...ok, scope: "session" })).toMatch(/names the session/);
    expect(checkAuthorizationInput({ ...ok, eventId: "evt_x" })).toMatch(/doesn't name/);
    expect(checkAuthorizationInput({ ...ok, maxPerMonth: 0 })).toMatch(/above zero/);
    expect(
      checkAuthorizationInput({ scope: "session", eventId: "evt_x", consentVersion: "v-1a" }),
    ).toBeNull();
  });
});

describe("unit adjustments and exceptions (E.19)", () => {
  it("needs a reason and never takes available below zero", () => {
    expect(checkUnitAdjustment({ units: 2, reason: "Goodwill", availableUnits: 0 })).toBeNull();
    expect(checkUnitAdjustment({ units: 2, reason: "no", availableUnits: 0 })).toMatch(/reason/);
    expect(checkUnitAdjustment({ units: 0, reason: "Goodwill", availableUnits: 3 })).toMatch(
      /non-zero/,
    );
    expect(checkUnitAdjustment({ units: -4, reason: "Wrong lot", availableUnits: 3 })).toMatch(
      /below zero/,
    );
    expect(checkUnitAdjustment({ units: -3, reason: "Wrong lot", availableUnits: 3 })).toBeNull();
  });

  it("an exception is positive, reasoned and bounded", () => {
    expect(checkUnitException({ units: 1, reason: "Owner approved", validDays: 30 })).toBeNull();
    expect(checkUnitException({ units: -1, reason: "Owner approved", validDays: 30 })).toMatch(
      /above zero/,
    );
    expect(checkUnitException({ units: 1, reason: "Owner approved", validDays: 0 })).toMatch(
      /Validity/,
    );
  });
});

describe("deferred revenue (E.17)", () => {
  it("every posting is a balanced pair", () => {
    for (const f of [
      deferRevenueEntries,
      recogniseRevenueEntries,
      reverseRecognitionEntries,
      deferredBreakageEntries,
    ])
      expect(() => assertBalanced(f(1234, "AED"))).not.toThrow();
  });

  it("a lot's slices add up to exactly what was deferred, however it divides", () => {
    const lot = { totalUnits: 3, deferredMinor: 1000, settledUnits: 0, settledMinor: 0 };
    const a = deferredShare({ ...lot, units: 1 });
    const b = deferredShare({ ...lot, settledUnits: 1, settledMinor: a, units: 1 });
    const c = deferredShare({ ...lot, settledUnits: 2, settledMinor: a + b, units: 1 });
    expect([a, b]).toEqual([333, 333]);
    expect(a + b + c).toBe(1000);
  });

  it("a reversal puts a slice back so it is recognised again", () => {
    const lot = { totalUnits: 4, deferredMinor: 1000, settledUnits: 1, settledMinor: 250 };
    const reversed = { ...lot, settledUnits: 0, settledMinor: 0 };
    expect(deferredShare({ ...reversed, units: 1 })).toBe(250);
  });
});

describe("PAYG modes (E.22)", () => {
  it("online always may book; the other modes need payg.unpaid = permit", () => {
    const p = { ...DEFAULT_BOOKING_POLICY };
    expect(paygBookingAllowed({ ...p, paygMode: "online", paygUnpaid: "block" })).toBe(true);
    expect(paygBookingAllowed({ ...p, paygMode: "on_arrival", paygUnpaid: "block" })).toBe(false);
    expect(paygBookingAllowed({ ...p, paygMode: "invoice_after", paygUnpaid: "permit" })).toBe(
      true,
    );
  });

  it("online invoices at booking, the rest at attendance", () => {
    expect(paygInvoiceMoment({ ...DEFAULT_BOOKING_POLICY, paygMode: "online" })).toBe("booking");
    expect(paygInvoiceMoment({ ...DEFAULT_BOOKING_POLICY, paygMode: "on_arrival" })).toBe(
      "attendance",
    );
  });

  it("money follows the units; an academy cancel always gives it back", () => {
    expect(paygMoneyOnCancel("family", "release")).toBe("refund");
    expect(paygMoneyOnCancel("family", "forfeit")).toBe("keep");
    expect(paygMoneyOnCancel("academy", "release")).toBe("refund");
  });
});
