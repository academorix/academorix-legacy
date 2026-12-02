/**
 * Purpose: the names the console's desk hardware home uses: the leader election that decides which tab owns the desk
 *          devices, and the browser storage key of this desk's device settings.
 * Boundary: constants only. The settings under `DESK_DEVICES_KEY` are `deviceConfigsSchema` JSON (device-local, no
 *           personal data, no secret); the academy's Ops switches never live here, they come from the server.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (one tab owns the devices; an Ops switch per academy per device, off by default).
 */

/** The leader election every console tab of this browser joins while it listens to a desk device. */
export const DEVICE_OWNER_ELECTION = "peripherals.devices";

/** Where this browser keeps its desk device settings (`deviceConfigsSchema` JSON); missing means every device off. */
export const DESK_DEVICES_KEY = "academorix.console.peripherals";
