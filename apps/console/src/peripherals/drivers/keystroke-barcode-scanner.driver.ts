/**
 * Purpose: `KeystrokeBarcodeScannerDriver`, the `BarcodeScanner` driver of the web console (`barcodeScanner.driver:
 *          "keystroke"`): a USB or Bluetooth scanner in keyboard-wedge mode types each code fast and ends it with
 *          Enter, and the tab tells that burst from a person typing by the gap between keys. No device API, no
 *          driver, no permission: the browser only sees keystrokes.
 * Boundary: a burst counts as a scan when every key follows the previous one within `keyGapMs`, it has `minLength` to
 *           `maxLength` characters, passes `scannedCodeSchema` (no control character) and ends with Enter; slower
 *           typing, held keys, IME composition and Ctrl / Meta / Alt never do, and losing the keyboard forgets the
 *           burst. Only the tab that leads the device owner election when the Enter arrives hands the code to its
 *           listeners; a following tab keeps the burst in memory only, so a leadership change mid-scan never yields a
 *           cut-off code. The election is joined with the first listener and left after the last. It observes keys
 *           without swallowing them. Keys live in memory for one burst; nothing is logged, stored or sent. A config that
 *           fails `barcodeScannerConfigSchema` or names another driver refuses its probe and never listens.
 * Runtime: browser (node in tests)
 * Governing contract: ACA-2792 wave h3 (keystroke-timing scanner, burst timing, Enter ends a scan, one tab owns the
 *                     devices); implements the h1 `BarcodeScanner` port; timing of Stackra's `HidBarcodeScannerDriver`
 *                     as copied in wave h2 (apps/desktop/NOTICE).
 */
import {
  PeripheralCapability,
  barcodeScannerConfigSchema,
  scannedCodeSchema,
  type BarcodeScanner,
  type CapabilityResult,
  type DeviceConfigs,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import type { LeaderElection } from "../coordinator";
import type { WebKeyEvent, WebKeySource } from "../types/web-key-source.type";

/** The scanner settings this driver reads. */
type ScannerConfig = DeviceConfigs["barcodeScanner"];

/** What runs while at least one listener is subscribed. */
interface Listening {
  /** This tab's place in the device owner election. */
  readonly election: LeaderElection;
  /** Stops the key stream. */
  readonly stopKeys: () => void;
}

/**
 * A keyboard-wedge scanner read from this tab's keystrokes.
 *
 * @example
 * const scanner = new KeystrokeBarcodeScannerDriver(devices.barcodeScanner, windowKeySource(window), () =>
 *   electDeviceOwner(window),
 * );
 * const stop = scanner.onScan((code) => checkIn(code));
 */
export class KeystrokeBarcodeScannerDriver implements BarcodeScanner {
  /** The timing and lengths; null when the config failed its schema or names another driver. */
  private readonly config: ScannerConfig | null;

  /** Where this tab's keystrokes come from. */
  private readonly keys: WebKeySource;

  /** Joins the device owner election. */
  private readonly elect: () => LeaderElection;

  /** The subscribed listeners. */
  private readonly listeners = new Set<(code: string) => void>();

  /** The election and the key stream, while listening. */
  private listening: Listening | null = null;

  /** The characters of the burst so far. */
  private buffer = "";

  /** The burst ran past `maxLength`: nothing of it counts until a pause or an Enter. */
  private overflowed = false;

  /** When the previous key arrived, on the page's clock. */
  private lastKeyAt = Number.NEGATIVE_INFINITY;

  /**
   * @param config - the desk's scanner settings (`deviceConfigsSchema`'s `barcodeScanner`).
   * @param keys - this tab's keystrokes.
   * @param elect - joins the device owner election (`electDeviceOwner`).
   */
  constructor(config: unknown, keys: WebKeySource, elect: () => LeaderElection) {
    const parsed = barcodeScannerConfigSchema.safeParse(config);
    this.config = parsed.success && parsed.data.driver === "keystroke" ? parsed.data : null;
    this.keys = keys;
    this.elect = elect;
  }

  /** A wedge scanner is a keyboard: there is nothing to ask, so it answers while its config holds. */
  async probe(): Promise<CapabilityResult> {
    if (this.config === null) return refuse(PeripheralCapability.Scanner, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Subscribes `listener`; the election and the key stream start with the first listener and stop after the last. */
  onScan(listener: (code: string) => void): () => void {
    const config = this.config;
    if (config === null) return () => undefined;
    this.listeners.add(listener);
    if (this.listening === null) {
      const election = this.elect();
      this.listening = {
        election,
        stopKeys: this.keys.start((event) => this.accept(event, config)),
      };
    }
    return () => {
      if (!this.listeners.delete(listener) || this.listeners.size > 0) return;
      const listening = this.listening;
      this.listening = null;
      listening?.stopKeys();
      listening?.election.resign();
      this.reset();
    };
  }

  /** Forgets the burst. */
  private reset(): void {
    this.buffer = "";
    this.overflowed = false;
  }

  /** Adds one keystroke to the burst, and hands a finished scan to the listeners when this tab leads. */
  private accept(event: WebKeyEvent, config: ScannerConfig): void {
    if (event.type === "leave") {
      this.reset();
      this.lastKeyAt = Number.NEGATIVE_INFINITY;
      return;
    }
    const isLate = event.at - this.lastKeyAt > config.keyGapMs;
    this.lastKeyAt = event.at;
    const isNotTyping = event.repeat || event.composing || event.modified;
    if (isLate || isNotTyping) this.reset();
    if (isNotTyping) return;
    if (event.key === "Enter") {
      const code = this.buffer;
      const counts = !this.overflowed && code.length >= config.minLength;
      this.reset();
      if (!counts || this.listening?.election.isLeader.get() !== true) return;
      if (!scannedCodeSchema.safeParse(code).success) return;
      for (const listener of this.listeners) listener(code);
      return;
    }
    if ([...event.key].length !== 1 || this.overflowed) return;
    if (this.buffer.length >= config.maxLength) {
      this.buffer = "";
      this.overflowed = true;
      return;
    }
    this.buffer += event.key;
  }
}
