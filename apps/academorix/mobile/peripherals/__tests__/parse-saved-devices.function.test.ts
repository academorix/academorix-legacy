/**
 * Purpose: unit tests of `parseSavedDevices`: stored JSON comes back as a value; nothing stored and text that is not
 *          JSON come back as `{}` (every device off).
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (each device off by default).
 */
import { deviceConfigsSchema } from "@academorix/peripherals";
import { describe, expect, it } from "vitest";

import { parseSavedDevices } from "../functions/parse-saved-devices.function";

describe("parseSavedDevices", () => {
  it("reads stored JSON", () => {
    expect(parseSavedDevices('{"receiptPrinter":{"enabled":true,"driver":"sunmi"}}')).toEqual({
      receiptPrinter: { enabled: true, driver: "sunmi" },
    });
  });

  it("reads nothing stored and broken text as every device off", () => {
    for (const text of [null, "", "{", "undefined"]) {
      const value = parseSavedDevices(text);
      expect(value).toEqual({});
      expect(
        Object.values(deviceConfigsSchema.parse(value)).every((device) => !device.enabled),
      ).toBe(true);
    }
  });
});
