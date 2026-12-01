/**
 * Purpose: `devicePermissions()`, the phone's permission prompts for the card terminal (wave h5): Android's runtime
 *          permissions for Bluetooth (SDK 31 and later) and location, asked right before the drivers use them.
 * Boundary: shows the system prompt only when the Stripe Terminal drivers ask (before discovery or Tap to Pay), never
 *           on its own. On iOS the system asks the first time Stripe Terminal's SDK uses Bluetooth or the location
 *           (with the purpose strings of the module's config plugin), and a refusal comes back from the SDK as an error
 *           the drivers read as `permission_denied`; so iOS answers `granted` here and lets the SDK ask. A prompt that
 *           throws answers `denied`.
 * Runtime: React Native (iOS, Android)
 * Governing contract: ACA-2792 wave h5 (Bluetooth and location permission prompts are needed).
 */
import { PermissionsAndroid, Platform } from "react-native";

import type { DevicePermissions } from "../../modules/card-terminal/src/types/device-permissions.type";
import { androidPermissionsFor, permissionAnswerOf } from "./permission-answer.function";

/**
 * The phone's prompts.
 *
 * @example
 * createDeskPeripherals({ academySwitches, saved, terminalServer, permissions: devicePermissions() });
 */
export function devicePermissions(): DevicePermissions {
  return {
    async request(permission) {
      if (Platform.OS !== "android") return "granted";
      const level =
        typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
      const names = androidPermissionsFor(permission, level);
      if (names.length === 0) return "granted";
      try {
        const results = await PermissionsAndroid.requestMultiple([...names]);
        return permissionAnswerOf(names.map((name) => results[name]));
      } catch {
        return "denied";
      }
    },
  };
}
