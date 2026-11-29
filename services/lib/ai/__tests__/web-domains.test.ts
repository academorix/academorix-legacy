import { describe, expect, it } from "vitest";

import { isPublicHostname, parseAllowedDomains, WEB_DOMAINS_MAX } from "../web-domains";

/* The operator's web search domains (item 11): plain public hostnames only, nothing "fixed". */

describe("parseAllowedDomains", () => {
  it("keeps plain hostnames, lower case, unique", () => {
    expect(parseAllowedDomains(" FIFA.com, uefa.com ,fifa.com,,")).toEqual([
      "fifa.com",
      "uefa.com",
    ]);
  });

  it("drops schemes, paths, ports, IPs, localhost and single labels", () => {
    expect(
      parseAllowedDomains(
        "https://fifa.com, fifa.com/laws, fifa.com:443, 10.0.0.1, localhost, intranet, a.local, x.internal, 1.2.3.4.5",
      ),
    ).toEqual([]);
  });

  it("empty or unset is an empty list (web mode off)", () => {
    expect(parseAllowedDomains("")).toEqual([]);
    expect(parseAllowedDomains(null)).toEqual([]);
    expect(parseAllowedDomains(undefined)).toEqual([]);
  });

  it("keeps at most 20", () => {
    const many = Array.from({ length: 30 }, (_, i) => `site${i}.org`).join(",");
    expect(parseAllowedDomains(many)).toHaveLength(WEB_DOMAINS_MAX);
  });
});

describe("isPublicHostname", () => {
  it("accepts sub-domains and refuses labels that start or end with a dash", () => {
    expect(isPublicHostname("www.thefa.com")).toBe(true);
    expect(isPublicHostname("-bad.com")).toBe(false);
    expect(isPublicHostname("bad-.com")).toBe(false);
    expect(isPublicHostname("[::1]")).toBe(false);
  });
});
