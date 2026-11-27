/*
 * Where the phone is, behind one interface: the phone's (`native.ts`, expo-location, while
 * the app is in use only) and a fake the tests and the demo use (`createFakeLocation`).
 *
 * A position is read at an event (a stamp at a visit's start or close) and handed to that call;
 * it is never watched, never a trail, never kept in the store and never sent anywhere else
 * (`checkPlace` keeps it out of the URL; the server keeps only the distance and the accuracy).
 *
 * Pure: no React Native import here.
 */

export type LocationPermission = "granted" | "denied" | "undetermined";

export interface PositionFix {
  lng: number;
  lat: number;
  /** Metres, as the phone estimates them (68 % confidence). */
  accuracyM: number;
  /** When the phone took it (ms). */
  at: number;
}

export interface LocationService {
  permission(): Promise<LocationPermission>;
  requestPermission(): Promise<LocationPermission>;
  /**
   * One position now, or `null`: not allowed, or none within `timeoutMs` (default 15 s). A fix
   * older than `maxAgeMs` (default 30 s) is not "now" and answers `null` too.
   */
  current(options?: { timeoutMs?: number; maxAgeMs?: number }): Promise<PositionFix | null>;
}

export const LOCATION_TIMEOUT_MS = 15_000;
export const LOCATION_MAX_AGE_MS = 30_000;

/** A fix the app can use: real coordinates, a real accuracy, and fresh. */
export function usableFix(
  fix: PositionFix | null,
  now: number,
  maxAgeMs = LOCATION_MAX_AGE_MS,
): PositionFix | null {
  if (!fix) return null;
  const { lng, lat, accuracyM, at } = fix;
  if (![lng, lat, accuracyM, at].every(Number.isFinite)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  if (accuracyM < 0) return null;
  if (now - at > maxAgeMs || at - now > maxAgeMs) return null;
  return fix;
}

export interface FakeLocation extends LocationService {
  /** The next answers of `current`, in order (the last one repeats). `null` is "no fix". */
  script(fixes: readonly (PositionFix | null)[]): void;
  setPermission(permission: LocationPermission): void;
  /** How many times a position was read. */
  readonly reads: number;
}

/** Positions for the tests and the demo: a script of fixes, read one per call. */
export function createFakeLocation(
  options: {
    permission?: LocationPermission;
    fixes?: readonly (PositionFix | null)[];
    now?: () => number;
  } = {},
): FakeLocation {
  let permission: LocationPermission = options.permission ?? "granted";
  let fixes: (PositionFix | null)[] = [...(options.fixes ?? [])];
  let reads = 0;
  const now = options.now ?? Date.now;
  return {
    permission: async () => permission,
    requestPermission: async () => {
      if (permission === "undetermined") permission = "granted";
      return permission;
    },
    async current(opts = {}) {
      if (permission !== "granted") return null;
      reads += 1;
      const next = fixes.length > 1 ? (fixes.shift() ?? null) : (fixes[0] ?? null);
      return usableFix(next, now(), opts.maxAgeMs);
    },
    script(next) {
      fixes = [...next];
    },
    setPermission(next) {
      permission = next;
    },
    get reads() {
      return reads;
    },
  };
}
