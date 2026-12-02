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
  });
});
