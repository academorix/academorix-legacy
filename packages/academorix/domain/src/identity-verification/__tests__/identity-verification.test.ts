import { describe, expect, it } from "vitest";
import {
  PURPOSE_SUBJECT,
  TERMINAL_STATUSES,
  VERIFICATION_PURPOSES,
  VERIFICATION_STATUSES,
  canTransitionVerification,
  isStillValid,
  safeReasons,
} from "../index";

describe("identity verification contract", () => {
  it("allows the happy path and blocks skipping the provider", () => {
    expect(canTransitionVerification("not_started", "session_created")).toBe(true);
    expect(canTransitionVerification("submitted", "verified")).toBe(true);
    expect(canTransitionVerification("not_started", "verified")).toBe(false);
  });

  it("terminal statuses re-open only through a new attempt or review", () => {
    for (const s of TERMINAL_STATUSES) {
      expect(canTransitionVerification(s, "in_progress")).toBe(false);
      expect(canTransitionVerification(s, "submitted")).toBe(false);
    }
    expect(canTransitionVerification("rejected", "needs_review")).toBe(true);
  });

  it("every status is reachable or a start state", () => {
    const reached = new Set<string>(["not_required", "not_started"]);
    for (const a of VERIFICATION_STATUSES)
      for (const b of VERIFICATION_STATUSES) if (canTransitionVerification(a, b)) reached.add(b);
    expect([...reached].sort()).toEqual([...VERIFICATION_STATUSES].sort());
  });

  it("hides anti-fraud reasons from clients", () => {
    expect(safeReasons(["document_expired", "possible_duplicate", "data_mismatch"])).toEqual([
      "document_expired",
    ]);
  });

  it("maps every purpose to a subject kind", () => {
    for (const p of VERIFICATION_PURPOSES) expect(PURPOSE_SUBJECT[p]).toBeDefined();
  });

  it("expires a result after validDays", () => {
    const at = "2026-01-01T00:00:00.000Z";
    expect(isStillValid(at, 365, new Date("2026-06-01"))).toBe(true);
    expect(isStillValid(at, 365, new Date("2027-01-02"))).toBe(false);
    expect(isStillValid(at, null, new Date("2040-01-01"))).toBe(true);
  });
});
