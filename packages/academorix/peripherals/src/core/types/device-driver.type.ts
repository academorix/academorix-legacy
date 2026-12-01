/**
 * Purpose: `DeviceDriver`, every driver name a device setting can pick, across the six devices.
 * Boundary: a type only, inferred from the device schemas; the keys of `DRIVER_PLATFORMS`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792.
 */
import type { DeviceConfigs } from "./device-configs.type";

/** A driver name. */
export type DeviceDriver = DeviceConfigs[keyof DeviceConfigs]["driver"];
