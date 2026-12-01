import { describe, expect, it } from "vitest";

import { academyInfoOf } from "../services/core.service";

/*
 * Spec 057 V.21, academy email + push: the plan gate is tenancy's `brandingFor` alone (an academy
 * without `academyBranding` answers `source: "fallback"` with no logo, palette or sender name),
 * and a send takes only what that answer carries. The invoice PDF and account mails have the same
 * check in commerce (invoice-pdf.test.ts) and identity (mailer-framing.test.ts).
 */

const answer = (source: "academy" | "fallback") => ({
  academy: { id: "ten_x", name: "Harbour Lions", shortName: null },
  logoUrl: source === "academy" ? "https://cdn.example/logo.png" : null,
  logoOn: "light" as const,
  palette:
    source === "academy"
      ? {
          band: "#123456",
          bandForeground: "#ffffff",
          keyline: "#ffaa00",
          accent: "#ffaa00",
          accentForeground: "#000000",
          link: "#123456",
        }
      : null,
  theme: null,
  email: { fromName: source === "academy" ? "Harbour Lions" : null, replyTo: null },
  defaultLocale: "en",
  pushAcademyName: true,
  source,
});

describe("plan gate: academy email and push (V.21)", () => {
  it("without the plan: no logo, palette or sender name; copy still names the academy", () => {
    const a = academyInfoOf(answer("fallback"));
    expect(a.logoUrl).toBeNull();
    expect(a.palette).toBeNull();
    expect(a.fromName).toBeNull();
    expect(a.name).toBe("Harbour Lions");
  });

  it("with the plan: the academy's frame", () => {
    const a = academyInfoOf(answer("academy"));
    expect(a.logoUrl).toBe("https://cdn.example/logo.png");
    expect(a.palette?.band).toBe("#123456");
    expect(a.fromName).toBe("Harbour Lions");
  });

  it("no branding answer: the generic fallback", () => {
    expect(academyInfoOf(null).logoUrl).toBeNull();
  });
});
