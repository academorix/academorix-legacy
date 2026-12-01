// Academorix file contract:
// Purpose: the entry of the desktop's desk hardware home (a driver home of packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs):
//          what main.ts and the peripherals bridge use to build, check and reach the desk's devices.
// Boundary: names each re-export and declares nothing. Outside this folder only this entry is imported; the drivers stay
//           behind `desktopPeripheralsProvider` and the ports of @academorix/peripherals.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (drivers in Electron main only, behind the bridge); README "Desk hardware".

export {
  CONFIG_TIMEOUT_MS,
  DEVICES_FILE,
  PERIPHERAL_SWITCHES,
  PRINTER_TIMEOUT_MS,
  RAW_PRINT_PORTS,
  SWITCHES_TTL_MS,
} from "./constants/peripherals.constant.ts";
export {
  academySwitchReader,
  type SwitchReader,
  type SwitchReaderDeps,
} from "./functions/academy-switch-reader.function.ts";
export { academySwitchesOf } from "./functions/academy-switches-of.function.ts";
export {
  createDeskHardware,
  type DeskHardware,
  type DeskHardwarePorts,
  type DeskState,
} from "./functions/desk-hardware.function.ts";
export {
  deskSessionToken,
  type DeskTokenKeychain,
} from "./functions/desk-session-token.function.ts";
export {
  desktopPeripheralsProvider,
  type DesktopProviderDeps,
} from "./functions/desktop-peripherals-provider.function.ts";
export {
  deviceConfigStore,
  type DeviceConfigStore,
} from "./functions/device-config-store.function.ts";
export { fetchMemberConfig, type GetLike } from "./functions/fetch-member-config.function.ts";
export { createKeyRelay, type KeyRelay } from "./functions/key-relay.function.ts";
export { mayHearScan, type FocusedWindowFacts } from "./functions/may-hear-scan.function.ts";
export { nodePrinterIo } from "./functions/node-printer-io.function.ts";
export { deskDevicesOff, parseDeskDevices } from "./functions/parse-desk-devices.function.ts";
export { parseLabel, parseReceipt } from "./functions/parse-print-input.function.ts";
export { windowLabelOf, type CreatedWindowFacts } from "./functions/window-label-of.function.ts";
export type { Clock, KeyInput, KeySource } from "./types/key-input.type.ts";
export type { PrinterFile, PrinterIo, PrinterSocket } from "./types/printer-io.type.ts";
