import { describe, expect, it } from "vitest";

import { terminalPairingSchema } from "../terminal-pairing.schema";

describe("terminalPairingSchema", () => {
  it("takes a reader id, a provider and an optional LAN address", () => {
    const pairing = { terminalId: "WSC513105011295", provider: "stripe_terminal", address: null };
    expect(terminalPairingSchema.parse(pairing)).toEqual(pairing);
    expect(terminalPairingSchema.parse({ ...pairing, address: "10.0.0.7:4242" }).address).toBe(
      "10.0.0.7:4242",
    );
  });

  it("refuses any card, PIN or key field and malformed ids", () => {
    const pairing = { terminalId: "T-1", provider: "stripe_terminal", address: null };
    for (const extra of ["cardNumber", "pan", "pin", "secretKey", "connectionToken"])
      expect(terminalPairingSchema.safeParse({ ...pairing, [extra]: "x" }).success).toBe(false);
    expect(terminalPairingSchema.safeParse({ ...pairing, terminalId: "" }).success).toBe(false);
    expect(terminalPairingSchema.safeParse({ ...pairing, terminalId: "a b" }).success).toBe(false);
    expect(terminalPairingSchema.safeParse({ ...pairing, provider: "Stripe" }).success).toBe(false);
    expect(
      terminalPairingSchema.safeParse({ ...pairing, address: "http://10.0.0.7/x" }).success,
    ).toBe(false);
  });
});
