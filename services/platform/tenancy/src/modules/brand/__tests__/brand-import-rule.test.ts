import { describe, expect, it } from "vitest";

import {
  BRAND_COLORS_MAX,
  brandDomain,
  brandProposal,
} from "../functions/brand-import-rule.function";
import { fakeBrandAnswer } from "../../../__tests__/fake-brand";

/*
 * Brand import, the pure part (plan 2026-11-11 item 12): only a public domain is ever sent to the
 * provider, and everything the provider answers is re-checked before it reaches a client.
 */

describe("brandDomain", () => {
  it("keeps the bare public domain of what the person typed", () => {
    expect(brandDomain("youracademy.com")).toBe("youracademy.com");
    expect(brandDomain("  https://www.YourAcademy.com/about?x=1#top ")).toBe("youracademy.com");
    expect(brandDomain("http://club.example.ae/")).toBe("club.example.ae");
    expect(brandDomain("youracademy.com.")).toBe("youracademy.com");
  });

  it("refuses IPs, localhost, private suffixes, ports, credentials and other schemes", () => {
    for (const bad of [
      "",
      "   ",
      "localhost",
      "http://localhost:3000",
      "10.0.0.1",
      "https://127.0.0.1/",
      "http://0x7f.1/",
      "https://[::1]/",
      "http://169.254.169.254/latest/meta-data",
      "metadata.google.internal",
      "router.lan",
      "printer.local",
      "nodot",
      "https://academy.com:8443",
      "https://user:pass@academy.com",
      "ftp://academy.com",
      "javascript:alert(1)",
      "file:///etc/passwd",
      `${"a".repeat(301)}.com`,
    ])
      expect(brandDomain(bad), bad).toBeNull();
  });
});

describe("brandProposal", () => {
  it("maps the provider's answer to a proposal", () => {
    const f = fakeBrandAnswer("elite.ae");
    expect(brandProposal("elite.ae", f.retrieve, f.styleguide)).toEqual({
      domain: "elite.ae",
      name: "Elite Academy",
      logoUrl: "https://media.example.test/elite/logo.png",
      logoDarkUrl: "https://media.example.test/elite/logo-dark.png",
      colors: [
        { hex: "#1a7f37", role: "primary" },
        { hex: "#ffd400", role: "secondary" },
      ],
      fonts: [
        { family: "Poppins", role: "heading" },
        { family: "Inter", role: "body" },
      ],
    });
  });

  it("drops anything that is not a plain value of the expected shape", () => {
    const p = brandProposal(
      "x.com",
      {
        brand: {
          title: "<script>alert(1)</script>\u0000 Club\n\nFC",
          logos: [
            { url: "javascript:alert(1)", type: "logo", mode: "light" },
            { url: "http://plain.example/logo.png", type: "logo", mode: "light" },
            { url: "https://u:p@cdn.example/logo.png", type: "logo", mode: "light" },
            { url: "https://cdn.example/icon.png", type: "icon", mode: "light" },
            { url: 42, type: "logo", mode: "dark" },
          ],
          colors: [
            { hex: "red" },
            { hex: "#12345" },
            { hex: "url(evil)" },
            { hex: "#ABCDEF" },
            { hex: "#abcdef" },
            "not an object",
          ],
        },
      },
      {
        styleguide: {
          typography: {
            headings: { h1: { fontFamily: "Evil; } body { x" } },
            p: { fontFamily: 7 },
          },
        },
      },
    );
    expect(p.name).toBe("script alert(1) /script Club FC");
    expect(p.name).not.toMatch(/[<>]/);
    // Only the https icon survives (full logos first, but each one here is refused).
    expect(p.logoUrl).toBe("https://cdn.example/icon.png");
    expect(p.logoDarkUrl).toBeNull();
    expect(p.colors).toEqual([{ hex: "#abcdef", role: "primary" }]);
    expect(p.fonts).toEqual([]);
  });

  it("caps colours, names roles in order, and survives an empty or hostile answer", () => {
    const colors = Array.from({ length: 10 }, (_, i) => ({ hex: `#00000${i}` }));
    const p = brandProposal("x.com", { brand: { colors } }, null);
    expect(p.colors).toHaveLength(BRAND_COLORS_MAX);
    expect(p.colors.map((c) => c.role)).toEqual([
      "primary",
      "secondary",
      "accent",
      "other",
      "other",
      "other",
    ]);
    for (const junk of [null, undefined, "x", 1, [], { brand: [] }, { brand: { logos: "x" } }])
      expect(brandProposal("x.com", junk, junk)).toEqual({
        domain: "x.com",
        name: null,
        logoUrl: null,
        logoDarkUrl: null,
        colors: [],
        fonts: [],
      });
  });

  it("keeps one font when heading and body are the same family", () => {
    const sg = {
      styleguide: {
        typography: { headings: { h1: { fontFamily: '"Inter"' } }, p: { fontFamily: "Inter" } },
      },
    };
    expect(brandProposal("x.com", {}, sg).fonts).toEqual([{ family: "Inter", role: "heading" }]);
  });
});
