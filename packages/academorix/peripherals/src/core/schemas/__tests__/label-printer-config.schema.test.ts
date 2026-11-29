import { describe, expect, it } from "vitest";

import { labelPrinterConfigSchema } from "../label-printer-config.schema";

describe("labelPrinterConfigSchema", () => {
  it("is off by default at 203 dpi", () => {
    expect(labelPrinterConfigSchema.parse({})).toEqual({
      enabled: false,
      driver: "memory",
      address: "",
      dpi: 203,
    });
  });

  it("needs an address for an enabled ZPL printer", () => {
    expect(labelPrinterConfigSchema.safeParse({ enabled: true, driver: "zpl" }).success).toBe(
      false,
    );
    expect(
      labelPrinterConfigSchema.safeParse({ enabled: true, driver: "zpl", address: "/dev/usb/lp1" })
        .success,
    ).toBe(true);
    expect(labelPrinterConfigSchema.safeParse({ dpi: 600 }).success).toBe(false);
  });
});
