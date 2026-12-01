import { describe, expect, it } from "vitest";

import { applyProviderStatus } from "../functions/delivery-status.function";

type Row = Parameters<typeof applyProviderStatus>[0];
const row = (status: string) =>
  ({
    status,
    attempts: [],
    lastError: "x",
    nextRetryAt: new Date(),
    updatedAt: new Date(0),
  }) as Row;

describe("applyProviderStatus (13.4)", () => {
  it("only moves forward", () => {
    const r = row("sent");
    expect(applyProviderStatus(r, "read", null, new Date())).toBe(true);
    expect(applyProviderStatus(r, "delivered", null, new Date())).toBe(false);
    expect(r.status).toBe("read");
  });
  it("failed records the reason and stops retries, but never beats delivered", () => {
    const r = row("sent");
    expect(applyProviderStatus(r, "failed", "twilio:30008", new Date())).toBe(true);
    expect(r).toMatchObject({ status: "failed", lastError: "twilio:30008", nextRetryAt: null });
    const d = row("delivered");
    expect(applyProviderStatus(d, "failed", "x", new Date())).toBe(false);
    expect(applyProviderStatus(d, "bounced", "resend:hard_bounce", new Date())).toBe(true);
  });
  it("is idempotent on redelivery and never revives a failed or bounced row", () => {
    const r = row("sent");
    expect(applyProviderStatus(r, "delivered", null, new Date())).toBe(true);
    expect(applyProviderStatus(r, "delivered", null, new Date())).toBe(false);
    expect(r.attempts).toHaveLength(1);
    for (const s of ["failed", "bounced"]) {
      const f = row(s);
      expect(applyProviderStatus(f, "delivered", null, new Date())).toBe(false);
      expect(applyProviderStatus(f, "sent", null, new Date())).toBe(false);
      expect(f.status).toBe(s);
    }
  });
  it("leaves skipped rows alone", () => {
    expect(applyProviderStatus(row("skipped"), "delivered", null, new Date())).toBe(false);
  });
});
