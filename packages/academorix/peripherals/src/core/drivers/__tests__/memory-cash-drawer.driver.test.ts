import { describe, expect, it } from "vitest";

import { MemoryCashDrawerDriver } from "../memory-cash-drawer.driver";

describe("MemoryCashDrawerDriver", () => {
  it("counts opens", async () => {
    const drawer = new MemoryCashDrawerDriver();
    expect(await drawer.probe()).toEqual({ ok: true, data: undefined });
    expect(await drawer.open()).toEqual({ ok: true, data: undefined });
    await drawer.open();
    expect(drawer.opened).toBe(2);
  });

  it("refuses while absent", async () => {
    const drawer = new MemoryCashDrawerDriver();
    drawer.isPresent = false;
    const refused = { ok: false, error: { code: "unavailable", capability: "print" } };
    expect(await drawer.probe()).toEqual(refused);
    expect(await drawer.open()).toEqual(refused);
    expect(drawer.opened).toBe(0);
  });
});
