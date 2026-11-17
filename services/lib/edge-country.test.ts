import { describe, expect, it } from "vitest";

import { countryNameFrom } from "./edge-country";

/* A coarse country NAME from the edge's country header (finding 48); never an address. */
describe("countryNameFrom", () => {
  it("turns the edge's two-letter code into an English country name", () => {
    expect(countryNameFrom({ "cf-ipcountry": "AE" })).toBe("United Arab Emirates");
    expect(countryNameFrom({ "cf-ipcountry": "gb" })).toBe("United Kingdom");
    expect(countryNameFrom({ "CF-IPCountry": ["EG"] })).toBe("Egypt");
  });

  it("answers null for a missing, unknown, Tor or malformed header", () => {
    expect(countryNameFrom({})).toBeNull();
    for (const v of ["", "XX", "T1", "UAE", "A", "1.2", "203.0.113.7", "<script>"])
      expect(countryNameFrom({ "cf-ipcountry": v }), v).toBeNull();
  });

  it("never carries an address even when one is sent in the header", () => {
    expect(
      countryNameFrom({ "cf-ipcountry": "203.0.113.7", "cf-connecting-ip": "203.0.113.7" }),
    ).toBeNull();
  });
});
