// Academorix file contract:
// Purpose: `createDeskHardware`, the desk's peripherals in Electron main: on every call it builds the ports from the
//          academy's Ops switches (from the server) and this desk's settings with `createPeripherals`, so a device works
//          only while both are on; it keeps the scanner listening only while the scanner is on, and hands each scan on.
// Boundary: over injected ports (switches, settings, the desktop drivers, the scan sender); imports no Electron. A switch
//           read that fails is every device off. A scan is re-checked against the academy's switch before it is sent,
//           then handed on as the code only: the page's own single-use check decides what a pickup or check-in code
//           does. Nothing scanned or printed is logged or stored here.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default; drivers refuse while it is off);
//                     @academorix/peripherals README "The factory".

import {
  createPeripherals,
  DEVICE_KEYS,
  type AcademySwitches,
  type DeviceConfigs,
  type Peripherals,
  type PeripheralsProvider,
} from "@academorix/peripherals";

import type { DeviceConfigStore } from "./device-config-store.function.ts";
import type { SwitchReader } from "./academy-switch-reader.function.ts";

/** Every device off. */
const ALL_OFF: AcademySwitches = Object.freeze({});

/** The status of a desk with no device on. */
const DESK_OFF: Peripherals["status"] = Object.freeze({
  receiptPrinter: "device_off",
  labelPrinter: "device_off",
  cashDrawer: "device_off",
  barcodeScanner: "device_off",
  cardTerminal: "device_off",
  customerDisplay: "device_off",
});

export interface DeskHardwarePorts {
  readonly switches: SwitchReader;
  readonly devices: DeviceConfigStore;
  readonly provider: PeripheralsProvider;
  /** Hands a scan to the focused window when it is one of ours that may hear it (main.ts decides with mayHearScan). */
  sendScan(code: string): void;
}

/** The desk's settings and why each device is on or refusing. */
export interface DeskState {
  readonly devices: DeviceConfigs;
  readonly status: Peripherals["status"];
}

export interface DeskHardware {
  /** The desk's ports now; a device whose switches are not both on refuses every call. */
  peripherals(): Promise<Peripherals>;
  /** The desk's settings and each device's status. */
  state(): Promise<DeskState>;
  /** Saves settings already checked by `parseDeskDevices`, then starts or stops the scanner to match. */
  configure(devices: DeviceConfigs): Promise<DeskState>;
  /** Starts the scanner when it is on, stops it otherwise (at start-up, when a window gains focus, after configure). */
  refreshScanner(): Promise<void>;
  /** Stops the scanner (at quit). */
  stopScanner(): void;
}

/**
 * The desk hardware over `ports`.
 *
 * @example
 * const hw = createDeskHardware({ switches, devices, provider, sendScan });
 * await (await hw.peripherals()).receiptPrinter.print(receipt); // refuses unless both switches are on
 */
export function createDeskHardware(ports: DeskHardwarePorts): DeskHardware {
  let stopScan: (() => void) | null = null;
  /** Scanner refreshes run one after another, so two never both subscribe. */
  let queue: Promise<void> = Promise.resolve();

  /** The desk's settings and the academy's switches; a desk with no device on never asks the server. */
  const inputs = async (): Promise<{
    devices: DeviceConfigs;
    academySwitches: AcademySwitches;
    anyOn: boolean;
  }> => {
    const devices = await ports.devices.get();
    const anyOn = DEVICE_KEYS.some((device) => devices[device].enabled);
    return { devices, academySwitches: anyOn ? await ports.switches.read() : ALL_OFF, anyOn };
  };

  const build = async (): Promise<Peripherals> => {
    const { devices, academySwitches } = await inputs();
    return createPeripherals({
      platform: "desktop",
      devices,
      academySwitches,
      provider: ports.provider,
    });
  };

  const stopScanner = (): void => {
    stopScan?.();
    stopScan = null;
  };

  const deliver = async (code: string): Promise<void> => {
    const switches = await ports.switches.read();
    if (switches.barcodeScanner !== true) {
      stopScanner();
      return;
    }
    ports.sendScan(code);
  };

  const refresh = async (): Promise<void> => {
    const desk = await build();
    stopScanner();
    if (desk.status.barcodeScanner !== "on") return;
    stopScan = desk.barcodeScanner.onScan((code) => {
      void deliver(code);
    });
  };

  const refreshScanner = (): Promise<void> => {
    queue = queue.then(refresh, refresh);
    return queue;
  };

  const state = async (): Promise<DeskState> => {
    const { devices, academySwitches, anyOn } = await inputs();
    // With no device on the server was not asked: every device is off by the desk's own setting.
    if (!anyOn) return { devices, status: DESK_OFF };
    const { status } = createPeripherals({
      platform: "desktop",
      devices,
      academySwitches,
      provider: ports.provider,
    });
    return { devices, status };
  };

  return {
    peripherals: build,
    state,
    async configure(devices) {
      await ports.devices.set(devices);
      await refreshScanner();
      return state();
    },
    refreshScanner,
    stopScanner,
  };
}
