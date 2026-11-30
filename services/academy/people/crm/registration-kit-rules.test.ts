/**
 * Kit handed out at registration (ACA-1912): which registrations may be handed kit, which
 * decisions put it back, and the key a put-back runs under. Plain unit test, no Encore runtime.
 */
import type { RegistrationDecision } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  cancelsWithKit,
  decisionReversesKit,
  isRegistrationStatus,
  kitHandOutAllowed,
  reverseKitKey,
} from "./registration-kit-rules";

describe("kitHandOutAllowed", () => {
  it("allows open and accepted requests, never closed ones or unknown statuses", () => {
    for (const s of ["submitted", "in_review", "waitlisted", "accepted"])
      expect(kitHandOutAllowed(s)).toBe(true);
    for (const s of ["declined", "withdrawn", "", "cancelled", "toString"])
      expect(kitHandOutAllowed(s)).toBe(false);
  });

  it("knows only the domain's statuses (no inherited object keys)", () => {
    expect(isRegistrationStatus("accepted")).toBe(true);
    expect(isRegistrationStatus("constructor")).toBe(false);
  });
});

describe("decisions that put kit back", () => {
  it("decline and withdraw cancel the request; the others do not", () => {
    expect(decisionReversesKit("decline")).toBe(true);
    expect(decisionReversesKit("withdraw")).toBe(true);
    const others: RegistrationDecision[] = ["accept", "waitlist", "start_review"];
    for (const d of others) expect(decisionReversesKit(d)).toBe(false);
  });

  it("only a decision the rules allow puts kit back", () => {
    expect(cancelsWithKit("in_review", "decline", "No places this term")).toBe(true);
    expect(cancelsWithKit("waitlisted", "withdraw", null)).toBe(true);
    // A decline without a reason is refused, so it must not take the kit back.
    expect(cancelsWithKit("in_review", "decline", " ")).toBe(false);
    // An accepted member keeps their kit: an accepted request cannot be declined or withdrawn.
    expect(cancelsWithKit("accepted", "decline", "Changed our mind")).toBe(false);
    expect(cancelsWithKit("accepted", "withdraw", null)).toBe(false);
    // Already closed: nothing more to put back from this decision.
    expect(cancelsWithKit("declined", "withdraw", null)).toBe(false);
    expect(cancelsWithKit("submitted", "accept", null)).toBe(false);
    expect(cancelsWithKit("not-a-status", "withdraw", null)).toBe(false);
  });
});

describe("reverseKitKey", () => {
  it("is stable for a retry and differs per phase, registration and client key", () => {
    const k = reverseKitKey("rgn_1", "before_decision", "key-12345678");
    expect(k).toBe(reverseKitKey("rgn_1", "before_decision", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_1", "after_decision", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_2", "before_decision", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_1", "before_decision", "key-87654321"));
  });

  it("fits commerce's Idempotency-Key shape", () => {
    const k = reverseKitKey("rgn_1", "hand_out_raced", "x".repeat(128));
    expect(k).toMatch(/^[A-Za-z0-9_.:-]{8,160}$/);
  });
});
