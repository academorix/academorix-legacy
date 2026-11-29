import { describe, expect, it } from "vitest";

import { escposDrawerKick } from "../escpos-drawer-kick.function";

describe("escposDrawerKick", () => {
  it("pulses pin 2 or pin 5", () => {
    expect([...escposDrawerKick(2)]).toEqual([0x1b, 0x70, 0, 25, 250]);
    expect([...escposDrawerKick(5)]).toEqual([0x1b, 0x70, 1, 25, 250]);
  });
});
