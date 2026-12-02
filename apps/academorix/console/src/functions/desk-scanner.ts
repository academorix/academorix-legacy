/*
 * The desk scanner for a screen (ACA-2792 wave h3): a keyboard-wedge QR or barcode scanner heard through the
 * `BarcodeScanner` port that the factory hands out (`@/peripherals`, the desk hardware home), never through a driver.
 *
 * Off by default twice over: the academy's Ops switch (`peripherals.barcodeScanner`, the server's answer) and this
 * browser's own setting must both be on. While the academy's switch is off the desk hardware home is not even loaded,
 * so the console's first load carries none of it. Only the tab that owns the desk devices (the leader of the device
 * owner election) acts on a scan. A scanned code is untrusted text: the screen still checks what it means, and the
 * server still spends a pickup code once.
 */
import type { DeviceStatus } from "@academorix/peripherals";

import type * as DeskHome from "../styles/peripherals";

/** Why the scanner is (not) listening: the port's status, `loading` before the home arrives, or `load_failed`. */
export type DeskScannerStatus = DeviceStatus | "loading" | "load_failed";

/** The part of the desk hardware home this needs. */
type DeskPeripheralsModule = Pick<typeof DeskHome, "createDeskPeripherals">;

/** What `startDeskScanner` needs. */
export interface DeskScannerInput {
  /** The academy's Ops switch for the scanner, as the server answered. */
  readonly academyOn: boolean;
  /** `web` in a browser, `desktop` inside either desktop shell. */
  readonly platform: "web" | "desktop";
  /** Where this browser keeps its desk settings; undefined when storage is blocked. */
  readonly storage: DeskHome.DeskStorage | undefined;
  /** Each scanned code. */
  readonly onScan: (code: string) => void;
  /** The scanner's status, once known (never synchronously). */
  readonly onStatus: (status: DeskScannerStatus) => void;
  /** Loads the desk hardware home; tests hand in their own. */
  readonly load?: () => Promise<DeskPeripheralsModule>;
}

/** The desk hardware home, in its own chunk. */
const loadDeskPeripherals = (): Promise<DeskPeripheralsModule> => import("@/styles/peripherals");

/**
 * Starts listening to the desk scanner; the returned function stops it (also before the home has loaded).
 *
 * @example
 * const stop = startDeskScanner({ academyOn, platform: "web", storage: localStorage, onScan, onStatus });
 */
export function startDeskScanner(input: DeskScannerInput): () => void {
  let stopped = false;
  let stopScan: (() => void) | null = null;
  if (!input.academyOn) {
    void Promise.resolve().then(() => {
      if (!stopped) input.onStatus("academy_off");
    });
    return () => {
      stopped = true;
    };
  }
  (input.load ?? loadDeskPeripherals)().then(
    (home) => {
      if (stopped) return;
      const peripherals = home.createDeskPeripherals({
        platform: input.platform,
        academySwitches: { barcodeScanner: input.academyOn },
        storage: input.storage,
      });
      input.onStatus(peripherals.status.barcodeScanner);
      stopScan = peripherals.barcodeScanner.onScan((code) => input.onScan(code));
    },
    () => {
      if (!stopped) input.onStatus("load_failed");
    },
  );
  return () => {
    stopped = true;
    stopScan?.();
    stopScan = null;
  };
}
