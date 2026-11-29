import { describe, expect, it, vi } from "vitest";
import { config } from "~encore/clients";

import { operatorSignInGate } from "../modules/support_access/actions/internal.action";

/*
 * Support's copy of the operator sign-in flag reader (`identity.operatorSignIn`, ON everywhere, a kill switch). The config endpoint
 * answers its catalogue default with `source: "defaults"` when its store is unreadable (it does not throw): that is
 * not a reading. The reader treats it as off and never remembers it, so a store answer that follows is taken at once.
 */
describe("support's operator sign-in flag reader", () => {
  // The real reader, before any test file swaps the gate.
  const read = operatorSignInGate.read;

  it("takes a defaults answer for off and does not remember it", async () => {
    const flag = vi.spyOn(config, "platformCapabilityFlag");
    try {
      flag.mockResolvedValueOnce({ on: true, source: "defaults" } as never);
      expect(await read()).toBe(false);
      // Not cached: the next call asks again and takes the store's answer.
      flag.mockResolvedValueOnce({ on: true, source: "store" } as never);
      expect(await read()).toBe(true);
      expect(flag).toHaveBeenCalledTimes(2);
    } finally {
      flag.mockRestore();
    }
  });

  it("takes an unreadable config for off, and a store reading is reused for a few seconds", async () => {
    const flag = vi.spyOn(config, "platformCapabilityFlag");
    // The first test left a fresh store reading in the reader's cache: move the clock past its 5 s.
    const at = Date.now() + 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => at);
    try {
      flag.mockRejectedValueOnce(new Error("config is down"));
      expect(await read()).toBe(false);
      flag.mockResolvedValueOnce({ on: true, source: "store" } as never);
      expect(await read()).toBe(true);
      // Remembered: no further call to config while the reading is fresh.
      expect(await read()).toBe(true);
      expect(flag).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
      flag.mockRestore();
    }
  });
});
