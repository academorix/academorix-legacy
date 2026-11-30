import { describe, expect, it } from "vitest";

import {
  assertConfirmed,
  canonicalArgs,
  CONFIRM_MS,
  confirmationMatches,
  confirmedWrite,
  NOT_CONFIRMED,
  writeKey,
  type ConfirmBinding,
  type StoredConfirmation,
} from "../functions/confirm-rule.function";

/*
 * Write confirmations (confirm-rule.ts; cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.5): a
 * token is bound to the person's channel, tool, exact arguments, resolved write and (chat) the
 * question and tool call; it expires after 15 minutes; and every write re-checks it before it
 * runs. The cache round trip (single use: deleted on success) is confirmations.ts, tested in the
 * Encore suites (mcp.test.ts, chat-agent.test.ts).
 */

const subject = { sessionId: "evt_1", athleteId: "ath_1", paygAuthorized: false, promoCode: null };
const binding: ConfirmBinding = {
  channel: "chat",
  tool: "book_session",
  args: canonicalArgs({ session: "r1", athlete: "r2" }),
  subject: canonicalArgs(subject),
  turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
  toolCallId: "call_1",
};
const now = 1_800_000_000_000;
const stored = (o: Partial<StoredConfirmation> = {}): StoredConfirmation => ({
  channel: binding.channel,
  tool: binding.tool,
  args: binding.args,
  subject: binding.subject,
  turnId: binding.turnId ?? null,
  toolCallId: binding.toolCallId ?? null,
  expiresAt: now + CONFIRM_MS,
  ...o,
});

describe("confirmationMatches", () => {
  it("matches exactly its binding, before it expires", () => {
    expect(confirmationMatches(stored(), binding, now)).toBe(true);
    expect(confirmationMatches(stored(), binding, now + CONFIRM_MS)).toBe(true);
    expect(confirmationMatches(stored(), binding, now + CONFIRM_MS + 1)).toBe(false);
    expect(confirmationMatches(undefined, binding, now)).toBe(false);
  });

  it("refuses another channel, tool, arguments, write, question or tool call", () => {
    for (const o of [
      { channel: "mcp" },
      { tool: "cancel_booking" },
      { args: canonicalArgs({ session: "r1", athlete: "r3" }) },
      { subject: canonicalArgs({ ...subject, athleteId: "ath_2" }) },
      { turnId: "00000000-0000-4000-8000-000000000000" },
      { toolCallId: "call_2" },
      { turnId: null },
    ])
      expect(confirmationMatches(stored(o), binding, now)).toBe(false);
  });
});

describe("canonicalArgs and writeKey", () => {
  it("ignore key order, undefined values and the token itself", () => {
    expect(canonicalArgs({ b: 1, a: 2, confirmationToken: "x", c: undefined })).toBe(
      canonicalArgs({ a: 2, b: 1 }),
    );
    expect(canonicalArgs({ a: null })).not.toBe(canonicalArgs({}));
  });

  it("derive a stable idempotency key per token and channel, never the token itself", () => {
    expect(writeKey("tok", "chat")).toBe(writeKey("tok", "chat"));
    expect(writeKey("tok", "chat")).not.toBe(writeKey("tok", "mcp"));
    expect(writeKey("tok", "chat")).not.toContain("tok");
  });
});

describe("assertConfirmed (inside every write)", () => {
  it("passes only a confirmation for this tool and exactly this resolved write", () => {
    const c = confirmedWrite("tok", binding);
    expect(assertConfirmed(c, "book_session", subject)).toBe("tok");
    expect(() => assertConfirmed(c, "cancel_booking", { bookingId: "bkg_1" })).toThrow(
      NOT_CONFIRMED,
    );
    expect(() => assertConfirmed(c, "book_session", { ...subject, athleteId: "ath_2" })).toThrow(
      NOT_CONFIRMED,
    );
  });

  it("a write without a confirmation, or with a forged one, is refused", () => {
    expect(() => assertConfirmed(null, "book_session", subject)).toThrow(NOT_CONFIRMED);
    expect(() => assertConfirmed(undefined, "book_session", subject)).toThrow(NOT_CONFIRMED);
    const forged = { token: "", binding } as unknown as Parameters<typeof assertConfirmed>[0];
    expect(() => assertConfirmed(forged, "book_session", subject)).toThrow(NOT_CONFIRMED);
  });

  it("a confirmed write cannot be edited after the check", () => {
    const c = confirmedWrite("tok", binding);
    expect(() => {
      (c.binding as { subject: string }).subject = "x";
    }).toThrow();
  });
});
