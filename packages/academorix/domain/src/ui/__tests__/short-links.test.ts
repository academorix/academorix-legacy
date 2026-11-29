import { describe, expect, it } from "vitest";

import {
  isAllowedShortTarget,
  isShortCode,
  isShortenableTarget,
  isShortLinkChannel,
  scanDay,
  shortLinkStatus,
  withShortLink,
  withUtm,
} from "../short-links";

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

  it("only shortens for sms / whatsapp / push / qr, never email", () => {
    expect(isShortLinkChannel("qr")).toBe(true);
    expect(isShortLinkChannel("email")).toBe(false);
  });

  it("accepts 10-char (public) or 22-char (secure) base62 codes only", () => {
    expect(isShortCode("aZ09bY18cX")).toBe(true);
    expect(isShortCode("aZ09bY18cXaZ09bY18cX12")).toBe(true);
    expect(isShortCode("aZ09bY18cXaZ09bY18cX1")).toBe(false);
    expect(isShortCode("aZ09bY18c")).toBe(false);
    expect(isShortCode("aZ09bY18c-")).toBe(false);
  });

  it("allows only our own hosts behind a short link (no open redirect)", () => {
    const apex = "academorix.com";
    expect(isAllowedShortTarget("https://console.academorix.com/pay/1", apex)).toBe(true);
    expect(isAllowedShortTarget("https://academorix.com/", apex)).toBe(true);
    expect(isAllowedShortTarget("http://localhost:3200/x", apex)).toBe(true);
    expect(isAllowedShortTarget("https://evilacademorix.com/", apex)).toBe(false);
    expect(isAllowedShortTarget("https://academorix.com.evil.io/", apex)).toBe(false);
    expect(isAllowedShortTarget("javascript:alert(1)", apex)).toBe(false);
  });

  it("puts the link on its own last line, or leaves the body alone", () => {
    expect(withShortLink("Fee due  ", "https://go.academorix.com/aZ09bY18cX")).toBe(
      "Fee due\nhttps://go.academorix.com/aZ09bY18cX",
    );
    expect(withShortLink("Fee due", null)).toBe("Fee due");
  });
});
