/**
 * Kit handed out at registration (ACA-1912): which registrations may be handed kit, which
 * decisions put it back, the key a put-back runs under, and how the put-back outbox retries,
 * backs off and dead-letters a reversal commerce could not take. Follow-ups (30 Nov): what people
 * knows about a registration's kit and when a decision may skip its row, and the hand-out's guard;
 * the column defaults to NULL ("not decided yet") and every create sets `none` explicitly.
 * Plain unit test, no Encore runtime.
 */
import { readFileSync } from "node:fs";

import type { RegistrationDecision } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  cancelsWithKit,
  decisionReversesKit,
  decisionStagesKitPutBack,
  guardNeedsReversal,
  KIT_GUARD_HOLD_MS,
  KIT_STATE_ON_CREATE,
  KIT_STATES,
  kitStateOf,
  isRegistrationStatus,
  KIT_REVERSAL_BASE_BACKOFF_MS,
  KIT_REVERSAL_MAX_ATTEMPTS,
  KIT_REVERSAL_MAX_BACKOFF_MS,
  KIT_REVERSAL_PERMANENT_CODES,
  KIT_REVERSAL_PHASES,
  kitHandOutAllowed,
  kitReversalBackoffMs,
  kitReversalOutcome,
  reverseKitKey,
} from "../actions/registration-kit-rules";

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
    const k = reverseKitKey("rgn_1", "decision", "key-12345678");
    expect(k).toBe(reverseKitKey("rgn_1", "decision", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_1", "hand_out_raced", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_1", "hand_out_guard", "key-12345678"));
    expect(reverseKitKey("rgn_1", "hand_out_guard", "key-12345678")).not.toBe(
      reverseKitKey("rgn_1", "hand_out_raced", "key-12345678"),
    );
    expect(k).not.toBe(reverseKitKey("rgn_2", "decision", "key-12345678"));
    expect(k).not.toBe(reverseKitKey("rgn_1", "decision", "key-87654321"));
  });

  it("fits commerce's Idempotency-Key shape", () => {
    for (const phase of KIT_REVERSAL_PHASES)
      expect(reverseKitKey("rgn_1", phase, "x".repeat(128))).toMatch(/^[A-Za-z0-9_.:-]{8,160}$/);
  });

  it("knows exactly the three phases the outbox table accepts (migration 26)", () => {
    expect([...KIT_REVERSAL_PHASES].sort()).toEqual([
      "decision",
      "hand_out_guard",
      "hand_out_raced",
    ]);
  });
});

describe("put-back outbox backoff", () => {
  it("waits 30 seconds after the first failure and doubles after each one", () => {
    expect(kitReversalBackoffMs(1)).toBe(KIT_REVERSAL_BASE_BACKOFF_MS);
    expect(KIT_REVERSAL_BASE_BACKOFF_MS).toBe(30_000);
    expect(kitReversalBackoffMs(2)).toBe(60_000);
    expect(kitReversalBackoffMs(3)).toBe(120_000);
    expect(kitReversalBackoffMs(7)).toBe(30_000 * 64);
  });

  it("never waits more than an hour, and treats a count below one as the first failure", () => {
    expect(KIT_REVERSAL_MAX_BACKOFF_MS).toBe(3_600_000);
    expect(kitReversalBackoffMs(8)).toBe(KIT_REVERSAL_MAX_BACKOFF_MS);
    expect(kitReversalBackoffMs(40)).toBe(KIT_REVERSAL_MAX_BACKOFF_MS);
    expect(kitReversalBackoffMs(0)).toBe(KIT_REVERSAL_BASE_BACKOFF_MS);
    expect(kitReversalBackoffMs(-3)).toBe(KIT_REVERSAL_BASE_BACKOFF_MS);
  });

  it("keeps a row retrying for at least an hour before it can dead-letter", () => {
    let waited = 0;
    for (let n = 1; n < KIT_REVERSAL_MAX_ATTEMPTS; n++) waited += kitReversalBackoffMs(n);
    expect(waited).toBeGreaterThanOrEqual(60 * 60_000);
  });
});

describe("put-back outbox outcome", () => {
  it("a reversal commerce took is done, counting the attempt", () => {
    expect(kitReversalOutcome(0, null)).toEqual({ kind: "done", attempts: 1 });
    expect(kitReversalOutcome(4, null)).toEqual({ kind: "done", attempts: 5 });
  });

  it("commerce down or busy retries with the backoff for that attempt", () => {
    for (const code of ["unavailable", "internal", "deadline_exceeded", "aborted", "unknown"])
      expect(kitReversalOutcome(0, code)).toEqual({
        kind: "retry",
        attempts: 1,
        delayMs: KIT_REVERSAL_BASE_BACKOFF_MS,
      });
    expect(kitReversalOutcome(2, "unavailable")).toEqual({
      kind: "retry",
      attempts: 3,
      delayMs: kitReversalBackoffMs(3),
    });
  });

  it("the tenth failure dead-letters the row, the ninth still retries", () => {
    expect(KIT_REVERSAL_MAX_ATTEMPTS).toBe(10);
    expect(kitReversalOutcome(KIT_REVERSAL_MAX_ATTEMPTS - 2, "unavailable").kind).toBe("retry");
    expect(kitReversalOutcome(KIT_REVERSAL_MAX_ATTEMPTS - 1, "unavailable")).toEqual({
      kind: "dead_letter",
      attempts: KIT_REVERSAL_MAX_ATTEMPTS,
    });
    expect(kitReversalOutcome(KIT_REVERSAL_MAX_ATTEMPTS + 3, "internal").kind).toBe("dead_letter");
  });

  it("a refusal no retry can change dead-letters at once", () => {
    for (const code of KIT_REVERSAL_PERMANENT_CODES)
      expect(kitReversalOutcome(0, code)).toEqual({ kind: "dead_letter", attempts: 1 });
    expect([...KIT_REVERSAL_PERMANENT_CODES].sort()).toEqual([
      "failed_precondition",
      "invalid_argument",
      "not_found",
      "permission_denied",
      "unauthenticated",
    ]);
  });
});

describe("what people knows about a registration's kit (follow-up, 30 Nov)", () => {
  it("reads only the states the column accepts; anything else is unknown", () => {
    expect([...KIT_STATES].sort()).toEqual(["attempted", "issued", "none"]);
    for (const k of KIT_STATES) expect(kitStateOf(k)).toBe(k);
    for (const v of [null, undefined, "", "NONE", "toString", 0, {}])
      expect(kitStateOf(v)).toBe(null);
  });

  it("a decision skips its put-back row only when no kit is known", () => {
    expect(decisionStagesKitPutBack("none")).toBe(false);
    expect(decisionStagesKitPutBack("issued")).toBe(true);
    expect(decisionStagesKitPutBack("attempted")).toBe(true);
    // Unknown (a registration from before migration 26): still staged.
    expect(decisionStagesKitPutBack(null)).toBe(true);
    expect(decisionStagesKitPutBack(kitStateOf("garbage"))).toBe(true);
  });
});

describe("the hand-out's guard row", () => {
  it("is held back well beyond any request's lifetime", () => {
    expect(KIT_GUARD_HOLD_MS).toBe(15 * 60_000);
    expect(KIT_GUARD_HOLD_MS).toBeGreaterThan(5 * 60_000);
  });

  it("puts kit back only when the request is closed (or gone) by the time it runs", () => {
    for (const s of ["declined", "withdrawn"]) expect(guardNeedsReversal(s)).toBe(true);
    expect(guardNeedsReversal(null)).toBe(true);
    expect(guardNeedsReversal("not-a-status")).toBe(true);
    for (const s of ["submitted", "in_review", "waitlisted", "accepted"])
      expect(guardNeedsReversal(s)).toBe(false);
  });
});

describe("kit_state defaults to NULL; a create sets none explicitly (CTO ruling, 30 Nov)", () => {
  const source = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

  it("a create writes none: nothing was handed out, so a decline needs no put-back row", () => {
    expect(KIT_STATE_ON_CREATE).toBe("none");
    expect(kitStateOf(KIT_STATE_ON_CREATE)).toBe("none");
    expect(decisionStagesKitPutBack(kitStateOf(KIT_STATE_ON_CREATE))).toBe(false);
  });

  it("NULL (the column default) reads as unknown, never as none or issued", () => {
    expect(kitStateOf(null)).toBe(null);
    expect(kitStateOf(null)).not.toBe("none");
    expect(kitStateOf(null)).not.toBe("issued");
  });

  it("a decline on NULL still writes the put-back row", () => {
    expect(cancelsWithKit("in_review", "decline", "No places this term")).toBe(true);
    expect(decisionStagesKitPutBack(kitStateOf(null))).toBe(true);
    expect(decisionStagesKitPutBack(kitStateOf(undefined))).toBe(true);
  });

  it("migration 26 leaves the column default NULL (no default of none)", () => {
    const sql = source("../../../database/migrations/26_registration_kit_guard.up.sql")
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("--"))
      .join("\n");
    expect(sql).toMatch(/ADD COLUMN kit_state text NULL DEFAULT NULL/);
    expect(sql).not.toMatch(/kit_state\s+SET\s+DEFAULT/i);
    expect(sql).not.toMatch(/DEFAULT\s+'none'/i);
  });

  it("every create path of a registration sets kit_state explicitly", () => {
    const code = source("../actions/registrations.action.ts");
    const creates = code.match(/em\.create\(RegistrationRow,/g) ?? [];
    expect(creates.length).toBeGreaterThan(0);
    expect(code.match(/kitState: KIT_STATE_ON_CREATE,/g) ?? []).toHaveLength(creates.length);
  });
});
