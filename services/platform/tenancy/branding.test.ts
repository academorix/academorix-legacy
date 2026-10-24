import { describe, expect, it } from "vitest";

import {
  DEFAULT_PREFS,
  logoIsUpload,
  logoSlotOf,
  prefsFrom,
  resolveBranding,
  sanitiseFromName,
  sanitiseReplyTo,
  shortNameOf,
} from "./branding";
import tenancySettings from "./settings";

/* Spec 057 V.6 / V.21: one branding read, plan-gated in one place, with a fallback frame. */

const row = {
  id: "ten_test",
  name: "Elite Academy",
  logoUrl: "https://assets.example/logo.png",
  theme: null,
  defaultLocale: "ar",
};

describe("logoSlotOf (#16)", () => {
  it("names the slot the public logo copy came from", () => {
    expect(logoSlotOf(null)).toBe("light");
    expect(logoSlotOf({ logo: { light: "fil_a", dark: "fil_b" } })).toBe("light");
    expect(logoSlotOf({ logo: { light: null, dark: "fil_b" } })).toBe("dark");
  });
});

describe("logoHosted (V.19)", () => {
  it("is set only for an uploaded logo of an entitled academy", () => {
    expect(logoIsUpload({ logo: { light: "fil_a", dark: null } })).toBe(true);
    expect(logoIsUpload({ logo: { light: null, dark: "fil_b" } })).toBe(true);
    expect(logoIsUpload({ logo: { light: "https://x.example/l.png", dark: null } })).toBe(false);
    expect(logoIsUpload(null)).toBe(false);
    // A typed https address (theme null here) is never fetched by a server.
    expect(resolveBranding(row, true).logoHosted).toBe(false);
    expect(resolveBranding(row, false).logoHosted).toBe(false);
  });
});

describe("short name (V.18)", () => {
  it("comes from branding.shortName, cleaned, whatever the plan", () => {
    const prefs = prefsFrom([{ key: "branding.shortName", value: "  Lions · FC  " }]);
    expect(resolveBranding(row, true, prefs).academy.shortName).toBe("Lions FC");
    expect(resolveBranding(row, false, prefs).academy.shortName).toBe("Lions FC");
    expect(resolveBranding(row, true).academy.shortName).toBeNull();
    expect(shortNameOf("A".repeat(30))).toHaveLength(20);
  });
});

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
    ).toEqual({ ...DEFAULT_PREFS, fromName: "Lions", forceFallback: true });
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

/* Row 2.36: the academy's Reply-To on its mail. */

describe("branding.email.replyTo", () => {
  it("an entitled academy's address becomes the Reply-To, lower-cased", () => {
    const b = resolveBranding(row, true, { ...DEFAULT_PREFS, replyTo: " Office@Elite.example " });
    expect(b.email.replyTo).toBe("office@elite.example");
  });

  it("empty, the fallback frame and header injection give no Reply-To", () => {
    expect(resolveBranding(row, true).email.replyTo).toBeNull();
    const set = { ...DEFAULT_PREFS, replyTo: "office@elite.example" };
    expect(resolveBranding(row, false, set).email.replyTo).toBeNull();
    const injected = { ...DEFAULT_PREFS, replyTo: "a@b.example\r\nBcc: x@y.example" };
    expect(resolveBranding(row, true, injected).email.replyTo).toBeNull();
  });

  it("sanitiseReplyTo accepts one plain address and refuses the rest", () => {
    expect(sanitiseReplyTo("coach+info@lions.co.uk")).toBe("coach+info@lions.co.uk");
    expect(sanitiseReplyTo("")).toBeNull();
    expect(sanitiseReplyTo("Lions <office@lions.example>")).toBeNull();
    expect(sanitiseReplyTo("a@lions.example, b@lions.example")).toBeNull();
    expect(sanitiseReplyTo("support@academorix.com")).toBeNull();
    expect(sanitiseReplyTo("x@mail.figentra.com")).toBeNull();
    expect(sanitiseReplyTo(`${"a".repeat(250)}@b.example`)).toBeNull();
  });

  it("prefsFrom reads it and keeps the default for a mistyped value", () => {
    expect(prefsFrom([{ key: "branding.email.replyTo", value: "o@l.example" }]).replyTo).toBe(
      "o@l.example",
    );
    expect(prefsFrom([{ key: "branding.email.replyTo", value: 3 }]).replyTo).toBe("");
  });

  it("the validator accepts empty and one address, refuses lists and our own domains", () => {
    const validate = tenancySettings["branding.email.replyTo"].validate!;
    const ctx = { parent: null };
    expect(validate("", ctx)).toBeNull();
    expect(validate("office@lions.example", ctx)).toBeNull();
    expect(validate("a@x.example; b@x.example", ctx)).not.toBeNull();
    expect(validate("help@academorix.com", ctx)).not.toBeNull();
  });
});
