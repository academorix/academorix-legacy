/**
 * Purpose: `DeviceStatus`, why a device's port is what it is: `on` (its driver is built), `academy_off` (the academy's
 *          Ops switch is off or missing), `device_off` (this desk's switch is off), `wrong_platform` (the driver does
 *          not run here), `no_driver` (this platform has no driver for it yet), `needs_receipt_printer` (a
 *          `printer_kick` drawer whose receipt printer is not on).
 * Boundary: a type only; shown in device settings, never sent anywhere. Every status but `on` means the port refuses
 *           every call with `unavailable`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792.
 */

/** A device's status. */
export type DeviceStatus =
  | "on"
  | "academy_off"
  | "device_off"
  | "wrong_platform"
  | "no_driver"
  | "needs_receipt_printer";
