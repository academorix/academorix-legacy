/**
 * Purpose: unit tests of `withSavedDevice`: one device's setting replaced, the others kept, a broken store read as every
 *          device off, and a config that fails its schema refused.
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5 (the device's own setting, off by default).
 */
import { deviceConfigsSchema } from "@academorix/peripherals";
import { describe, expect, it } from "vitest";

import { withSavedDevice } from "../functions/with-saved-device.function";

describe("withSavedDevice", () => {
  it("turns this phone's card terminal on and keeps the other devices", () => {
    const saved = JSON.stringify({ receiptPrinter: { enabled: true, driver: "sunmi" } });
    const next = deviceConfigsSchema.parse(
      JSON.parse(
        withSavedDevice(saved, "cardTerminal", { enabled: true, driver: "stripe_terminal" }),
      ),
    );
    expect(next.cardTerminal).toEqual({ enabled: true, driver: "stripe_terminal" });
    expect(next.receiptPrinter).toMatchObject({ enabled: true, driver: "sunmi" });
  });

  it("reads nothing stored, text that is not JSON or a broken setting as every device off", () => {
    for (const saved of [null, "not json", JSON.stringify({ cardTerminal: { enabled: "yes" } })]) {
      const next = deviceConfigsSchema.parse(
        JSON.parse(withSavedDevice(saved, "cardTerminal", { enabled: false, driver: "memory" })),
      );
      expect(next.receiptPrinter.enabled).toBe(false);
      expect(next.cardTerminal).toEqual({ enabled: false, driver: "memory" });
    }
  });

  it("refuses a config that fails its device's schema", () => {
    expect(() =>
      withSavedDevice(
        null,
        "cardTerminal",
        JSON.parse('{"enabled":true,"driver":"stripe_terminal","key":"x"}'),
      ),
    ).toThrow();
  });
});
