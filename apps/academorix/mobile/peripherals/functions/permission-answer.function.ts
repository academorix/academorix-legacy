/**
 * Purpose: `androidPermissionsFor(permission, sdkLevel)`, the Android runtime permissions a card reader's Bluetooth or
 *          location needs on that SDK level, and `permissionAnswerOf(results)`, the one answer of a multi-permission
 *          request.
 * Boundary: pure. Bluetooth on Android 12 (SDK 31) and later is `BLUETOOTH_SCAN` and `BLUETOOTH_CONNECT`; earlier it is
 *           an install-time permission (nothing to ask). Location is `ACCESS_FINE_LOCATION`. A request is `granted` only
 *           when every permission is; `blocked` when any is `never_ask_again` (the app shows Settings); else `denied`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (Bluetooth and location permission prompts).
 */
import type {
  DevicePermission,
  PermissionAnswer,
} from "../../modules/card-terminal/src/types/device-permissions.type";

/** The Android runtime permission names a card reader asks for. */
export type AndroidCardReaderPermission =
  | "android.permission.BLUETOOTH_SCAN"
  | "android.permission.BLUETOOTH_CONNECT"
  | "android.permission.ACCESS_FINE_LOCATION";

/**
 * The runtime permissions `permission` needs on `sdkLevel`.
 *
 * @example
 * androidPermissionsFor("bluetooth", 34); // ["android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT"]
 * androidPermissionsFor("bluetooth", 30); // []
 */
export function androidPermissionsFor(
  permission: DevicePermission,
  sdkLevel: number,
): readonly AndroidCardReaderPermission[] {
  if (permission === "location") return ["android.permission.ACCESS_FINE_LOCATION"];
  return sdkLevel >= 31
    ? ["android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT"]
    : [];
}

/**
 * The answer of a request whose permissions answered `results` (Android's `granted`, `denied`, `never_ask_again`).
 *
 * @example
 * permissionAnswerOf(["granted", "never_ask_again"]); // "blocked"
 */
export function permissionAnswerOf(results: readonly (string | undefined)[]): PermissionAnswer {
  if (results.every((result) => result === "granted")) return "granted";
  return results.some((result) => result === "never_ask_again") ? "blocked" : "denied";
}
