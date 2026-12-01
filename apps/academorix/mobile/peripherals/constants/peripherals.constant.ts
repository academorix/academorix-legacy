/**
 * Purpose: `MOBILE_DESK_DEVICES_KEY`, where this phone or tablet keeps its desk device settings.
 * Boundary: a constant only. The settings under it are `deviceConfigsSchema` JSON (device-local addresses and pins, no
 *           personal data, no secret); the academy's Ops switches never live there, they come from the server
 *           (`GET /me/config` flags).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (each device off by default).
 */

/** Where this device keeps its desk device settings (`deviceConfigsSchema` JSON); missing means every device off. */
export const MOBILE_DESK_DEVICES_KEY = "academorix.mobile.peripherals";
