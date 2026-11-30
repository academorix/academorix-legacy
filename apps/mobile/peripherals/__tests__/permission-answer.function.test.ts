/**
 * Purpose: unit tests of `androidPermissionsFor` and `permissionAnswerOf`: the runtime permissions a card reader needs
 *          per Android level, and one answer for a multi-permission request (granted only when all are).
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5 (Bluetooth and location permission prompts).
 */
import { describe, expect, it } from "vitest";

import { androidPermissionsFor, permissionAnswerOf } from "../functions/permission-answer.function";

describe("androidPermissionsFor", () => {
  it("asks for Bluetooth scan and connect from Android 12, nothing before", () => {
    expect(androidPermissionsFor("bluetooth", 31)).toEqual([
      "android.permission.BLUETOOTH_SCAN",
      "android.permission.BLUETOOTH_CONNECT",
    ]);
    expect(androidPermissionsFor("bluetooth", 30)).toEqual([]);
  });

  it("asks for the fine location on every level", () => {
    expect(androidPermissionsFor("location", 26)).toEqual([
      "android.permission.ACCESS_FINE_LOCATION",
    ]);
    expect(androidPermissionsFor("location", 35)).toEqual([
      "android.permission.ACCESS_FINE_LOCATION",
    ]);
  });
});

describe("permissionAnswerOf", () => {
  it("is granted only when every permission is", () => {
    expect(permissionAnswerOf(["granted", "granted"])).toBe("granted");
    expect(permissionAnswerOf(["granted", "denied"])).toBe("denied");
    expect(permissionAnswerOf(["granted", undefined])).toBe("denied");
  });

  it("is blocked when the phone will not ask again", () => {
    expect(permissionAnswerOf(["denied", "never_ask_again"])).toBe("blocked");
  });
});
