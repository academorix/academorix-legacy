import { describe, expect, it } from "vitest";

import { isShortenableTarget, scanDay, shortLinkStatus, withUtm } from "./short-links";

const utm = { source: "qr", medium: "print", campaign: "spring-trials" };

describe("short links", () => {
  it("applies the UTM convention and replaces stale keys", () => {
    expect(withUtm("https://a.test/join?utm_source=old&x=1", utm)).toBe(
      "https://a.test/join?x=1&utm_source=qr&utm_medium=print&utm_campaign=spring-trials",
    );
    expect(() => withUtm("https://a.test", { ...utm, campaign: "Spring Trials" })).toThrow();
  });

  it("revocation wins over expiry; no expiry never expires", () => {
    const now = new Date("2026-10-16T00:00:00Z");
    const past = new Date("2026-10-15T00:00:00Z");
    expect(shortLinkStatus({ expiresAt: null, revokedAt: null }, now)).toBe("active");
    expect(shortLinkStatus({ expiresAt: past, revokedAt: null }, now)).toBe("expired");
    expect(shortLinkStatus({ expiresAt: past, revokedAt: now }, now)).toBe("revoked");
  });

  it("buckets scans by UTC day and rejects non-http targets", () => {
    expect(scanDay(new Date("2026-10-16T23:59:59Z"))).toBe("2026-10-16");
    expect(isShortenableTarget("https://a.test/x")).toBe(true);
    expect(isShortenableTarget("javascript:alert(1)")).toBe(false);
    expect(isShortenableTarget("nope")).toBe(false);
  });
});
