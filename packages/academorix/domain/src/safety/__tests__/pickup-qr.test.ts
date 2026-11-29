import { describe, expect, it } from "vitest";

import { parsePickupQr, pickupQrPayload } from "../pickup";

describe("pickup QR", () => {
  it("round-trips a code through the payload", () => {
    expect(parsePickupQr(pickupQrPayload("482913"))).toBe("482913");
  });

  it("accepts a bare 6-digit code", () => {
    expect(parsePickupQr(" 482913 ")).toBe("482913");
  });

  it("rejects anything else", () => {
    expect(parsePickupQr("https://example.com/?code=482913")).toBeNull();
    expect(parsePickupQr("academorix://pickup?code=48291")).toBeNull();
    expect(parsePickupQr("academorix://pickup?code=48291a")).toBeNull();
    expect(parsePickupQr("")).toBeNull();
  });
});
