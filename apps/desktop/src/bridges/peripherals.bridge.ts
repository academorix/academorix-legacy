// Academorix file contract:
// Purpose: desk hardware's bridges (ACA-2792): print a receipt, print a label, open the cash drawer (a drawer kick over
//          ESC/POS), read and save this desk's device settings, and the scan event. Stackra's three print bridges
//          (STA-339 never generated their preload) re-created on the local Bridge kind, with Stackra's input limits.
// Boundary: main window only. Every input is checked before a port runs (orderId up to 64 characters, up to 1000 lines
//           of up to 256, a label's id, copies, ZPL and raster bounds; settings by `parseDeskDevices`); a refused input
//           changes nothing. A device whose academy Ops switch or desk setting is off answers a refusal value, never
//           a throw. Registered beside start() by `registerPeripheralsBridges` (generated), with the sender and window
//           checks of every bridge.
// Runtime: Electron main process.
// Governing contract: ACA-2792; Stackra PrintReceiptBridge / PrintLabelBridge (apps/desktop/NOTICE); README "Desk hardware".

import {
  parseDeskDevices,
  parseLabel,
  parseReceipt,
  type DeskHardware,
} from "../peripherals/index.ts";
import {
  BridgeInputError,
  defineBridge,
  defineEvent,
  noInput,
  type RegisteredBridge,
} from "./bridge.kind.ts";

/** A scan for the focused window (`{ code }`): sent to the focused main window only, never logged. */
export const SCAN_EVENT = defineEvent({ name: "peripherals.scan", windows: ["main"] });

/** `value` when the parser accepted the input; otherwise the call is refused. */
function accepted<T>(key: string, value: T | null): T {
  if (value === null) throw new BridgeInputError(key);
  return value;
}

export function peripheralsBridges(hw: DeskHardware): RegisteredBridge[] {
  return [
    defineBridge({
      key: "peripherals.receipt.print",
      windows: ["main"],
      parse: (input: unknown) => accepted("peripherals.receipt.print", parseReceipt(input)),
      handle: async (receipt) => (await hw.peripherals()).receiptPrinter.print(receipt),
    }),
    defineBridge({
      key: "peripherals.drawer.open",
      windows: ["main"],
      parse: noInput("peripherals.drawer.open"),
      handle: async () => (await hw.peripherals()).cashDrawer.open(),
    }),
    defineBridge({
      key: "peripherals.label.print",
      windows: ["main"],
      parse: (input: unknown) => accepted("peripherals.label.print", parseLabel(input)),
      handle: async (label) => (await hw.peripherals()).labelPrinter.print(label),
    }),
    defineBridge({
      key: "peripherals.devices",
      windows: ["main"],
      parse: noInput("peripherals.devices"),
      handle: () => hw.state(),
    }),
    defineBridge({
      key: "peripherals.configure",
      windows: ["main"],
      parse: (input: unknown) => accepted("peripherals.configure", parseDeskDevices(input)),
      handle: (devices) => hw.configure(devices),
    }),
  ];
}
