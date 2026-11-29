import { describe, expect, it } from "vitest";

import { countryNameFrom } from "../edge-country";

const EDGE = { "cf-connecting-ip": "203.0.113.7" };

/* A coarse country NAME from the edge's country header (finding 48); never an address. */
describe("countryNameFrom", () => {
  it("turns the edge's two-letter code into an English country name", () => {
    expect(countryNameFrom({ ...EDGE, "cf-ipcountry": "AE" })).toBe("United Arab Emirates");
    expect(countryNameFrom({ ...EDGE, "cf-ipcountry": "gb" })).toBe("United Kingdom");
    expect(countryNameFrom({ ...EDGE, "CF-IPCountry": ["EG"] })).toBe("Egypt");
  });

  it("answers null for a missing, unknown, Tor or malformed header", () => {
    expect(countryNameFrom(EDGE)).toBeNull();
    for (const v of ["", "XX", "T1", "UAE", "A", "1.2", "203.0.113.7", "<script>"])
      expect(countryNameFrom({ ...EDGE, "cf-ipcountry": v }), v).toBeNull();
  });

  it("never carries an address even when one is sent in the header", () => {
    expect(countryNameFrom({ ...EDGE, "cf-ipcountry": "203.0.113.7" })).toBeNull();
  });

  it("trusts the header only on a request Cloudflare connected for a visitor, like the IP helper", () => {
    // No connecting address (local development, tests): a header anyone typed is not believed.
    expect(countryNameFrom({ "cf-ipcountry": "AE" })).toBeNull();
    expect(countryNameFrom({ "cf-ipcountry": "AE", "x-forwarded-for": "203.0.113.7" })).toBeNull();
    expect(countryNameFrom({ "cf-ipcountry": "AE", "cf-connecting-ip": "  " })).toBeNull();
    // A Worker's subrequest (the shared egress address, in any spelling) carries the Worker's
    // country, never the visitor's, even with our edge proof beside it.
    for (const ip of ["2a06:98c0:3600::103", "2A06:98C0:3600:0:0:0:0:103"])
      expect(
        countryNameFrom({
          "cf-connecting-ip": ip,
          "cf-ipcountry": "AE",
          "x-academorix-edge-proof": "p".repeat(40),
        }),
        ip,
      ).toBeNull();
    // A real connecting address: believed.
    expect(countryNameFrom({ "cf-connecting-ip": "2001:db8::7", "cf-ipcountry": "AE" })).toBe(
      "United Arab Emirates",
    );
  });
});
