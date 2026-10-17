import { describe, expect, it } from "vitest";

import { resolveBranding, sanitiseFromName } from "./branding";

/* Spec 057 V.6 / V.21: one branding read, plan-gated in one place, with a fallback frame. */

const row = {
  id: "ten_test",
  name: "Elite Academy",
  logoUrl: "https://assets.example/logo.png",
  theme: null,
  defaultLocale: "ar",
};

describe("resolveBranding", () => {
  it("an entitled academy gets its own frame and from-name", () => {
    const b = resolveBranding(row, true);
    expect(b.source).toBe("academy");
    expect(b.logoUrl).toBe(row.logoUrl);
    expect(b.email.fromName).toBe("Elite Academy");
    expect(b.palette).toBeNull(); // no theme → Academorix band
  });

  it("without academyBranding the frame is Academorix but the name stays for copy", () => {
    const b = resolveBranding(row, false);
    expect(b.source).toBe("fallback");
    expect(b.academy.name).toBe("Elite Academy");
    expect(b.logoUrl).toBeNull();
    expect(b.palette).toBeNull();
    expect(b.theme).toBeNull();
    expect(b.email.fromName).toBeNull();
    expect(b.defaultLocale).toBe("ar");
  });
});

describe("sanitiseFromName", () => {
  it("strips header-breaking characters, addresses and URLs", () => {
    expect(sanitiseFromName('Elite\r\nBcc: x@y.com "FC" <a>')).toBe("Elite Bcc: xy.com FC a");
    expect(sanitiseFromName("Lions https://evil.example FC")).toBe("Lions FC");
  });

  it("caps at 64 characters", () => {
    expect(sanitiseFromName("a".repeat(100))).toHaveLength(64);
  });

  it("refuses empty names and impersonation", () => {
    expect(sanitiseFromName("  ")).toBeNull();
    expect(sanitiseFromName(null)).toBeNull();
    expect(sanitiseFromName("Academorix Support")).toBeNull();
    expect(sanitiseFromName("Gmail Team")).toBeNull();
  });
});
