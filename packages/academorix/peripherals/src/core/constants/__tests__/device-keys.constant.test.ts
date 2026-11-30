import { describe, expect, it } from "vitest";

import { deviceConfigsSchema } from "../../schemas/device-configs.schema";
import { DEVICE_KEYS } from "../device-keys.constant";

describe("DEVICE_KEYS", () => {
  it("lists the six devices in the issue's order, frozen", () => {
    expect(DEVICE_KEYS).toEqual([
      "barcodeScanner",
      "receiptPrinter",
      "cardTerminal",
      "cashDrawer",
      "labelPrinter",
      "customerDisplay",
    ]);
    expect([...DEVICE_KEYS].sort()).toEqual(Object.keys(deviceConfigsSchema.shape).sort());
    expect(Object.isFrozen(DEVICE_KEYS)).toBe(true);
  });
});
