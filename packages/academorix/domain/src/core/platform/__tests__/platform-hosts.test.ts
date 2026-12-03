import { describe, expect, it } from "vitest";

import { isPlatformHost, PLATFORM_DOMAINS, PLATFORM_SUFFIXES } from "../platform-hosts";

/*
 * ACA-3137 FLAG 9: one list of our own domains. A platform host, under any suffix, is never an
 * academy's custom domain; the `.site` and `.online` hosts are classified as ours like the others.
 */
describe("platform hosts (ACA-3137 FLAG 9)", () => {
  it("names every domain we own, plus workers.dev and localhost", () => {
    expect([...PLATFORM_DOMAINS].sort()).toEqual(
      [
        "academorix.app",
        "academorix.com",
        "academorix.dev",
        "academorix.online",
        "academorix.site",
      ].sort(),
    );
    expect([...PLATFORM_SUFFIXES]).toEqual([...PLATFORM_DOMAINS, "workers.dev", "localhost"]);
  });

  it("a host under any platform suffix is ours, in every spelling", () => {
    for (const suffix of PLATFORM_SUFFIXES)
      for (const host of [suffix, `falcons.${suffix}`, `a.b.${suffix}`])
        expect(isPlatformHost(host), host).toBe(true);
    for (const host of [
      "falcons.academorix.site",
      "academorix.site",
      "FALCONS.Academorix.Site:443",
      "falcons.academorix.site.",
      "console.academorix.online",
      "auth.academorix.online",
      "falcons.academorix.online",
      "falcons.sites.academorix.online",
      "api.academorix.online",
      "x.academorix.app",
      "preview.workers.dev",
    ])
      expect(isPlatformHost(host), host).toBe(true);
  });

  it("an academy's own domain and our look-alikes are not ours", () => {
    for (const host of [
      "portal.elitefc.ae",
      "academy.figentra.com",
      "evilacademorix.site",
      "academorix.site.evil.test",
      "academorix-online.com",
      "notacademorix.com",
      "academorix.com.evil.example",
      "xacademorix.online",
      "",
    ])
      expect(isPlatformHost(host), host).toBe(false);
  });
});
