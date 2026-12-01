import { describe, expect, it } from "vitest";

import { PeripheralCapability } from "../peripheral-capability.enum";

describe("PeripheralCapability", () => {
  it("names the four capabilities the ports refuse with, spelled as Stackra's", () => {
    expect(Object.values(PeripheralCapability)).toEqual([
      "print",
      "scanner",
      "card_terminal",
      "window",
    ]);
    expect(Object.isFrozen(PeripheralCapability)).toBe(true);
  });
});
