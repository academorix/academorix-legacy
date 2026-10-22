/*
 * HID barcode / QR scanners ("keyboard wedge") type the code as a fast burst of keystrokes ended by
 * Enter. A person types slower, so a burst is told apart by the gap between keys.
 * shortcut: printable single-key bursts only (no scanner prefix/suffix config), upgrade when a
 * scanner model needs a prefix.
 */
export interface ScanBuffer {
  /** Feed one keydown; returns the finished code on Enter, else null. */
  push(key: string, at: number): string | null;
}

export function createScanBuffer(opts: { maxGapMs?: number; minLength?: number } = {}): ScanBuffer {
  const maxGap = opts.maxGapMs ?? 50;
  const minLength = opts.minLength ?? 4;
  let buf = "";
  let last = 0;
  return {
    push(key, at) {
      if (buf && at - last > maxGap) buf = ""; // too slow: a person, not a scanner
      last = at;
      if (key === "Enter") {
        const code = buf;
        buf = "";
        return code.length >= minLength ? code : null;
      }
      if (key.length === 1) buf += key;
      return null;
    },
  };
}
