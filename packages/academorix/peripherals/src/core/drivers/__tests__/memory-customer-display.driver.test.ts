import { describe, expect, it } from "vitest";

import type { CustomerDisplayView } from "../../../contracts/types/customer-display-view.type";
import { MemoryCustomerDisplayDriver } from "../memory-customer-display.driver";

const VIEW: CustomerDisplayView = {
  lines: [{ label: "Kit", amount: { amountMinor: 18_000, currency: "AED" } }],
  total: { amountMinor: 18_000, currency: "AED" },
  message: null,
};

describe("MemoryCustomerDisplayDriver", () => {
  it("shows and clears", async () => {
    const display = new MemoryCustomerDisplayDriver();
    expect(await display.show(VIEW)).toEqual({ ok: true, data: undefined });
    expect(display.current).toEqual(VIEW);
    await display.clear();
    expect(display.current).toBeNull();
    expect(display.shown).toEqual([VIEW]);
  });

  it("refuses when absent", async () => {
    const display = new MemoryCustomerDisplayDriver();
    display.isPresent = false;
    const refused = { ok: false, error: { code: "unavailable", capability: "window" } };
    expect(await display.probe()).toEqual(refused);
    expect(await display.show(VIEW)).toEqual(refused);
    expect(await display.clear()).toEqual(refused);
  });
});
