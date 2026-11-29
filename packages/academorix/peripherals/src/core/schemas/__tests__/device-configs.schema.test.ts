import { describe, expect, it } from "vitest";

import { deviceConfigsSchema } from "../device-configs.schema";

describe("deviceConfigsSchema", () => {
  it("parses nothing into every device switched off", () => {
    const devices = deviceConfigsSchema.parse({});
    expect(devices).toEqual({
      receiptPrinter: { enabled: false, driver: "memory", address: "", paperWidthDots: 576 },
      labelPrinter: { enabled: false, driver: "memory", address: "", dpi: 203 },
      cashDrawer: { enabled: false, driver: "memory", pin: 2 },
      barcodeScanner: {
        enabled: false,
        driver: "memory",
        keyGapMs: 50,
        minLength: 3,
        maxLength: 512,
      },
      cardTerminal: { enabled: false, driver: "memory" },
      customerDisplay: { enabled: false, driver: "memory" },
    });
  });

  it("refuses an unknown device and any extra field, so no secret or card field can be kept", () => {
    expect(deviceConfigsSchema.safeParse({ kitchenPrinter: {} }).success).toBe(false);
    expect(
      deviceConfigsSchema.safeParse({ cardTerminal: { enabled: true, apiKey: "sk_test_x" } })
        .success,
    ).toBe(false);
    expect(
      deviceConfigsSchema.safeParse({ cardTerminal: { pan: "4242424242424242" } }).success,
    ).toBe(false);
    expect(
      deviceConfigsSchema.safeParse({ receiptPrinter: { connectionToken: "pst_test_x" } }).success,
    ).toBe(false);
  });

  it("refuses a driver a device does not have", () => {
    expect(deviceConfigsSchema.safeParse({ cashDrawer: { driver: "escpos" } }).success).toBe(false);
    expect(deviceConfigsSchema.safeParse({ labelPrinter: { driver: "epson" } }).success).toBe(
      false,
    );
  });
});
