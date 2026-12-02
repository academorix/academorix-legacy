/**
 * Purpose: `DevicePermissions`, how the Stripe Terminal drivers ask the phone for Bluetooth and location before they
 *          use them; and `DevicePermission`, `PermissionAnswer`.
 * Boundary: a type only. The desk hardware home binds it to the platform's prompts (Android's runtime permissions;
 *           iOS asks for Bluetooth and location itself when the SDK first uses them). The module never asks on its own;
 *           anything but `granted` is a refusal (`permission_denied`).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (Bluetooth and location prompts); ADR 0052 (Stackra's `SystemPermissions` of
 *                     `@stackra/platform`, re-stated so no platform package is pulled, see NOTICE).
 */

/** A permission a card reader needs. */
export type DevicePermission = "bluetooth" | "location";

/** What the phone answered. */
export type PermissionAnswer = "granted" | "denied" | "blocked";

/** The phone's permission prompts. */
export interface DevicePermissions {
  /** Asks for `permission` (shows the system prompt when the phone has not answered yet). */
  request(permission: DevicePermission): Promise<PermissionAnswer>;
}
