/*
 * HID barcode / QR scanners ("keyboard wedge") type the code as a fast burst of keystrokes ended
 * by Enter (some scanners end with Tab). A person types slower, so a burst is told apart by the
 * gap between keys: a longer pause starts over.
 *
 * Only plain printable keys count. A scanner that adds a prefix or suffix character needs its
 * configuration cleared (or set to Enter-only); the station's setup notes say so.
 */
export interface ScanBuffer {
  /** Feed one keydown; returns the finished code on Enter / Tab, else null. */
  push(key: string, at: number): string | null;
  /** Forget a half-typed burst (the keyboard went elsewhere). */
  reset(): void;
}

export interface ScanBufferOptions {
  /** Longest pause between two keys of one scan. */
  maxGapMs?: number;
  /** Shortest code that counts as a scan. */
  minLength?: number;
  /** Longest code; a longer burst is not a scan. */
  maxLength?: number;
}

export const SCAN_MAX_GAP_MS = 50;
export const SCAN_MIN_LENGTH = 4;
export const SCAN_MAX_LENGTH = 256;

export function createScanBuffer(opts: ScanBufferOptions = {}): ScanBuffer {
  const maxGap = opts.maxGapMs ?? SCAN_MAX_GAP_MS;
  const minLength = opts.minLength ?? SCAN_MIN_LENGTH;
  const maxLength = opts.maxLength ?? SCAN_MAX_LENGTH;
  let buf = "";
  let last = 0;
  return {
    push(key, at) {
      if (buf && at - last > maxGap) buf = ""; // too slow: a person, not a scanner
      last = at;
      if (key === "Enter" || key === "Tab") {
        const code = buf;
        buf = "";
        return code.length >= minLength ? code : null;
      }
      if (key.length === 1) {
        buf += key;
        if (buf.length > maxLength) buf = "";
      }
      return null;
    },
    reset() {
      buf = "";
    },
  };
}

/**
 * A scanner types into whatever has focus before the page knows it was a scan. This is what that
 * field should hold once the scan is taken out: the value without the trailing code.
 */
export function withoutScan(value: string, code: string): string {
  return value.endsWith(code) ? value.slice(0, value.length - code.length) : value;
}

/** Drops the same code from two scans fired back to back (a trigger held, a double read). */
export function createScanDeduper(windowMs = 2500) {
  let lastCode = "";
  let lastAt = -Infinity;
  return (code: string, at: number): boolean => {
    const repeat = code === lastCode && at - lastAt < windowMs;
    lastCode = code;
    lastAt = at;
    return !repeat;
  };
}
