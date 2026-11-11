import { describe, expect, it } from "vitest";

import { isFormerSiteHost } from "./site-hosts";

describe("isFormerSiteHost (ADR-0021 §4: an apex change)", () => {
  const former = ["sites.academorix.com"];

  it("is true only for a host under a former apex", () => {
    expect(isFormerSiteHost("Falcons.sites.academorix.com:443", former)).toBe(true);
    expect(isFormerSiteHost("falcons.sites.academorix.com.", former)).toBe(true);
    expect(isFormerSiteHost("falcons.academorix.example", former)).toBe(false);
    expect(isFormerSiteHost("sites.academorix.com", former)).toBe(false);
    expect(isFormerSiteHost("evilsites.academorix.com", former)).toBe(false);
  });

  it("is never true while no apex has been left", () => {
    expect(isFormerSiteHost("falcons.sites.academorix.com", [])).toBe(false);
    expect(isFormerSiteHost("falcons.sites.academorix.com", [""])).toBe(false);
  });
});
