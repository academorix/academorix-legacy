import { describe, expect, it } from "vitest";

import { DEFAULT_PREFS, prefsFrom, resolveBranding, sanitiseFromName } from "./branding";
import tenancySettings from "./settings";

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

/* V.7: `branding.*` settings. */

describe("branding settings", () => {
  it("branding.email.fromName overrides the academy name, sanitised", () => {
    const b = resolveBranding(row, true, { ...DEFAULT_PREFS, fromName: 'Elite "FC" <x@y>' });
    expect(b.email.fromName).toBe("Elite FC xy");
  });

  it("an impersonating fromName falls back to the academy name", () => {
    const b = resolveBranding(row, true, { ...DEFAULT_PREFS, fromName: "Academorix Team" });
    expect(b.email.fromName).toBe("Elite Academy");
  });

  it("the operator's branding.fallback forces the Academorix frame for an entitled academy", () => {
    const b = resolveBranding(row, true, { ...DEFAULT_PREFS, forceFallback: true });
    expect(b.source).toBe("fallback");
    expect(b.logoUrl).toBeNull();
    expect(b.email.fromName).toBeNull();
    expect(b.academy.name).toBe("Elite Academy");
  });

  it("carries branding.push.academyName through either frame", () => {
    const off = { ...DEFAULT_PREFS, pushAcademyName: false };
    expect(resolveBranding(row, true, off).pushAcademyName).toBe(false);
    expect(resolveBranding(row, false, off).pushAcademyName).toBe(false);
    expect(resolveBranding(row, true).pushAcademyName).toBe(true);
  });

  it("prefsFrom keeps defaults for missing or mistyped values", () => {
    expect(prefsFrom([])).toEqual(DEFAULT_PREFS);
    expect(
      prefsFrom([
        { key: "branding.email.fromName", value: "Lions" },
        { key: "branding.push.academyName", value: "no" },
        { key: "branding.fallback", value: true },
      ]),
    ).toEqual({ fromName: "Lions", pushAcademyName: true, forceFallback: true });
  });
});

describe("branding.email.fromName validator", () => {
  const validate = tenancySettings["branding.email.fromName"].validate!;
  const ctx = { parent: null };
  it("accepts empty and plain names", () => {
    expect(validate("", ctx)).toBeNull();
    expect(validate("Elite Academy", ctx)).toBeNull();
  });
  it("refuses addresses, links and impersonation", () => {
    expect(validate("x@y.com", ctx)).not.toBeNull();
    expect(validate("Lions https://evil.example", ctx)).not.toBeNull();
    expect(validate("Gmail Team", ctx)).not.toBeNull();
  });
});
