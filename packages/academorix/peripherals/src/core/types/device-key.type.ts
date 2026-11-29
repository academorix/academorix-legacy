/**
 * Purpose: `DeviceKey`, the name of one of the six desk devices: the receipt and label printers, the cash drawer, the
 *          scanner, the card terminal and the customer display.
 * Boundary: a type only; the keys of `DeviceConfigs`, of the academy's Ops switches and of `Peripherals`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (the six ports of the owner's 29 Nov comment).
 */
import type { DeviceConfigs } from "./device-configs.type";

/** One of the six devices. */
export type DeviceKey = keyof DeviceConfigs;
