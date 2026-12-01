import { describe, expect, it } from "vitest";

import { academyLogoFor, academyLogoTile, workspaceSlugOf } from "../academy-address.function";

describe("workspaceSlugOf", () => {
  it("reads a slug, a tenant host, a full address or a ?workspace= link", () => {
    expect(workspaceSlugOf(" Kouta ")).toBe("kouta");
    expect(workspaceSlugOf("kouta.academorix.com")).toBe("kouta");
    expect(workspaceSlugOf("https://kouta-sandbox.academorix.com/sign-in?x=1")).toBe(
      "kouta-sandbox",
    );
    expect(workspaceSlugOf("https://console.academorix.com/?workspace=kouta")).toBe("kouta");
  });
  it("refuses platform hosts, other domains and malformed slugs", () => {
    expect(workspaceSlugOf("")).toBeNull();
    expect(workspaceSlugOf("console.academorix.com")).toBeNull();
    expect(workspaceSlugOf("app.academorix.com")).toBeNull();
    expect(workspaceSlugOf("kouta.console.academorix.com")).toBeNull();
    expect(workspaceSlugOf("example.com")).toBeNull();
    expect(workspaceSlugOf("-kouta")).toBeNull();
    expect(workspaceSlugOf("kou ta")).toBeNull();
  });
});

describe("academyLogoFor", () => {
  const logo = (light: string | null, dark: string | null) => ({ logo: { light, dark } });
  it("picks the mode's logo, falling back to the light one", () => {
    expect(academyLogoFor(logo("https://l.png", "https://d.png"), "dark")).toBe("https://d.png");
    expect(academyLogoFor(logo("https://l.png", null), "dark")).toBe("https://l.png");
    expect(academyLogoFor(logo("https://l.png", "https://d.png"), "light")).toBe("https://l.png");
  });
  it("a dark-backgrounds-only logo shows in light mode on a dark tile (#16)", () => {
    expect(academyLogoFor(logo(null, "https://d.png"), "light")).toBe("https://d.png");
    expect(academyLogoTile(logo(null, "https://d.png"), "light")).toBe("#18181B");
    expect(academyLogoTile(logo("https://l.png", null), "dark")).toBe("#FFFFFF");
    expect(academyLogoTile(logo("https://l.png", "https://d.png"), "dark")).toBeNull();
  });
  it("never returns a non-https address or a missing academy", () => {
    expect(academyLogoFor(logo("http://l.png", "data:x"), "dark")).toBeNull();
    expect(academyLogoFor(null, "light")).toBeNull();
  });
});
