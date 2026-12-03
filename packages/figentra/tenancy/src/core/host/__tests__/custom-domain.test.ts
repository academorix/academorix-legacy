import { PLATFORM_SUFFIXES as SOURCE } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { customDomainFromHost, isCustomHost, PLATFORM_SUFFIXES } from "../custom-domain";

describe("custom domains", () => {
  it("is an academy's own host, never ours, an address or local", () => {
    expect(isCustomHost("portal.elitefc.ae")).toBe(true);
    for (const h of [
      "console.academorix.com",
      "elite.academorix.online",
      "preview.workers.dev",
      "localhost",
      "127.0.0.1",
      "[::1]",
      "intranet",
    ])
      expect(isCustomHost(h)).toBe(false);
  });

  it("names the page's host, lower-cased and without its port", () => {
    expect(customDomainFromHost("Portal.EliteFC.ae", "academorix.com")).toBe("portal.elitefc.ae");
    expect(customDomainFromHost("academy.figentra.com:443", "academorix.com")).toBe(
      "academy.figentra.com",
    );
  });

  it("the build's own apex is ours too", () => {
    expect(customDomainFromHost("kouta.example.test", "example.test")).toBeNull();
    expect(customDomainFromHost("example.test", "example.test")).toBeNull();
  });

  it("keeps the platform list short and exact", () => {
    expect([...PLATFORM_SUFFIXES]).toContain("academorix.com");
    // ACA-3137 FLAG 9: the one list, from @academorix/domain.
    expect(PLATFORM_SUFFIXES).toBe(SOURCE);
  });

  it("a platform host under any suffix is never an academy's custom domain (ACA-3137 FLAG 9)", () => {
    for (const suffix of PLATFORM_SUFFIXES)
      for (const host of [suffix, `falcons.${suffix}`, `a.b.${suffix}`]) {
        expect(isCustomHost(host), host).toBe(false);
        expect(customDomainFromHost(host, ""), host).toBeNull();
      }
    // The academy websites' domains are ours: .site (production) and .online (staging-aws).
    for (const host of [
      "falcons.academorix.site",
      "academorix.site",
      "falcons.sites.academorix.online",
      "console.academorix.online",
      "FALCONS.Academorix.Site.",
    ])
      expect(isCustomHost(host), host).toBe(false);
    // Look-alikes are other people's domains.
    for (const host of ["evilacademorix.site", "academorix.site.evil.test", "portal.elitefc.ae"])
      expect(isCustomHost(host), host).toBe(true);
  });
});
