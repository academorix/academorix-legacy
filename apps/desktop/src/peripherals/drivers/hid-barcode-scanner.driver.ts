// Academorix file contract:
// Purpose: `HidBarcodeScannerDriver`, the `BarcodeScanner` driver of Electron main (`barcodeScanner.driver: "hid"`): a
//          USB or Bluetooth scanner in keyboard-wedge mode types each code and an Enter, and main reads those keystrokes
//          before the page does, with no native module. Copied from Stackra and changed to `implements BarcodeScanner`
//          with a zod config and an injected key stream and clock (see apps/desktop/NOTICE).
// Boundary: main only, over a `KeySource` (main.ts feeds it from our own windows' `before-input-event`). A burst counts
//           as a scan when every key follows the previous one within `keyGapMs`, all keys went to the same page, it has
//           `minLength` to `maxLength` characters, holds no control character and ends with Enter; slower typing, held
//           keys and modified keys never do. It observes keys without swallowing them, so a focused field still gets
//           them. Keys are held in memory for one burst only; nothing is logged or stored. A config that fails
//           `hidScannerConfigSchema` refuses its probe and never listens.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (USB keyboard scanner, burst timing, ends on Enter); Stackra ADR 0253 decisions 2 to 4.

import {
  PeripheralCapability,
  scannedCodeSchema,
  type BarcodeScanner,
  type CapabilityResult,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import {
  hidScannerConfigSchema,
  type HidScannerConfig,
} from "../schemas/hid-scanner-config.schema.ts";
import type { Clock, KeyInput, KeySource } from "../types/key-input.type.ts";

/**
 * A keyboard-wedge scanner read in main.
 *
 * @example
 * const scanner = new HidBarcodeScannerDriver(devices.barcodeScanner, keyRelay.source, Date.now);
 * const stop = scanner.onScan((code) => sendToFocusedWindow(code));
 */
export class HidBarcodeScannerDriver implements BarcodeScanner {
  /** The timing and lengths; null when the config failed its schema. */
  private readonly config: HidScannerConfig | null;

  /** Where the keystrokes come from. */
  private readonly keys: KeySource;

  /** When each key arrived. */
  private readonly now: Clock;

  /** The subscribed listeners. */
  private readonly listeners = new Set<(code: string) => void>();

  /** The characters of the burst so far. */
  private buffer = "";

  /** The burst ran past `maxLength`: nothing of it counts until a pause or an Enter. */
  private overflowed = false;

  /** When the previous key arrived, in epoch milliseconds. */
  private lastKeyAt = Number.NEGATIVE_INFINITY;

  /** The page the previous key went to. */
  private lastSource: number | null = null;

  /** Stops the key stream; set while listening. */
  private stopKeys: (() => void) | null = null;

  /**
   * @param config - the desk's scanner settings (`deviceConfigsSchema`'s `barcodeScanner`).
   * @param keys - the keystrokes of our own windows.
   * @param now - the time source each keystroke is stamped with.
   */
  constructor(config: unknown, keys: KeySource, now: Clock) {
    const parsed = hidScannerConfigSchema.safeParse(config);
    this.config = parsed.success ? parsed.data : null;
    this.keys = keys;
    this.now = now;
  }

  /** A wedge scanner is a keyboard: there is nothing to ask, so it answers while its config holds. */
  async probe(): Promise<CapabilityResult> {
    if (this.config === null) return refuse(PeripheralCapability.Scanner, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Subscribes `listener`; the key stream starts with the first listener and stops after the last. */
  onScan(listener: (code: string) => void): () => void {
    const config = this.config;
    if (config === null) return () => undefined;
    this.listeners.add(listener);
    if (this.stopKeys === null)
      this.stopKeys = this.keys.start((input) => this.accept(input, config));
    return () => {
      if (!this.listeners.delete(listener) || this.listeners.size > 0) return;
      this.stopKeys?.();
      this.stopKeys = null;
      this.reset();
    };
  }

  /** Forgets the burst. */
  private reset(): void {
    this.buffer = "";
    this.overflowed = false;
  }

  /** Adds one keystroke to the burst, and hands a finished scan to the listeners. */
  private accept(input: KeyInput, config: HidScannerConfig): void {
    if (input.type !== "keyDown") return;
    const now = this.now();
    const isLate = now - this.lastKeyAt > config.keyGapMs;
    const isOtherPage = this.lastSource !== null && this.lastSource !== input.source;
    this.lastKeyAt = now;
    this.lastSource = input.source;
    if (input.isAutoRepeat || isLate || isOtherPage) this.reset();
    if (input.isAutoRepeat) return;
    if (input.key === "Enter") {
      const code = this.buffer;
      const counts = !this.overflowed && code.length >= config.minLength;
      this.reset();
      if (counts && scannedCodeSchema.safeParse(code).success)
        for (const listener of this.listeners) listener(code);
      return;
    }
    if (input.key.length !== 1 || input.control || input.meta || input.alt) return;
    if (this.overflowed) return;
    if (this.buffer.length >= config.maxLength) {
      this.buffer = "";
      this.overflowed = true;
      return;
    }
    this.buffer += input.key;
  }
}
