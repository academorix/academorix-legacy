// The quality steps and the choice of the first one. Pure: the view reads the device and passes what it found
// (never a builder), so the choice is testable in Node.

export type Quality = "high" | "medium" | "low";

/** What the device said about itself; every field is optional (a browser may not offer it). */
export interface DeviceHints {
  hardwareConcurrency?: number;
  /** Gigabytes, as `navigator.deviceMemory` reports (rounded down to a power of two, at most 8). */
  deviceMemory?: number;
  reducedMotion?: boolean;
}

/** A device with four cores or fewer, 4 GB or less, or a wish for less motion starts at "medium"; every other starts "high". */
export function initialQuality(d: DeviceHints = {}): Quality {
  if (d.reducedMotion) return "medium";
  const small = (n: number | undefined) => typeof n === "number" && n > 0 && n <= 4;
  if (small(d.hardwareConcurrency) || small(d.deviceMemory)) return "medium";
  return "high";
}
