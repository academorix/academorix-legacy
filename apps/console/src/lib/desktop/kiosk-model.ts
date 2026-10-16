/*
 * The front-desk kiosk's pure rules (docs/adr/0021, backlog 3D.7): reading a HID barcode / QR
 * scanner, and the lock PIN. No imports, no storage: the Node test runner loads it as is.
 *
 * A USB / Bluetooth scanner in keyboard-wedge mode "types" the code in a burst (a few ms between
 * characters) and ends with Enter. A person types slower. `createScanReader` tells them apart by
 * the gap between keys, so a scan works wherever the focus is and a name typed by hand never
 * triggers a check-in by accident.
 */

/** Longest gap between two characters of one scan. Scanners send 1–15 ms; people 80 ms and up. */
export const SCAN_MAX_GAP_MS = 50;
/** The shortest code worth acting on (a display id like `ATH-000123` is 10). */
export const SCAN_MIN_LENGTH = 4;
/** Longer is not a code. */
export const SCAN_MAX_LENGTH = 64;

export interface ScanReader {
  /**
   * Feed a `keydown` (`key` is `KeyboardEvent.key`, `at` its `timeStamp`). Answers the finished
   * code on Enter after a burst, else null. Modifier / navigation keys are ignored.
   */
  push(key: string, at: number): string | null;
  /** Drop a half-read burst (the page lost focus, the lock came on). */
  reset(): void;
}

export function createScanReader(maxGapMs = SCAN_MAX_GAP_MS): ScanReader {
  let buffer = "";
  let last = 0;
  return {
    push(key, at) {
      if (key === "Enter") {
        const code = normalizeScan(buffer);
        buffer = "";
        return code.length >= SCAN_MIN_LENGTH ? code : null;
      }
      // One character only: "Shift", "Tab", "ArrowUp"… are named keys.
      if ([...key].length !== 1) return null;
      if (buffer && at - last > maxGapMs) buffer = "";
      buffer += key;
      last = at;
      if (buffer.length > SCAN_MAX_LENGTH * 2) buffer = "";
      return null;
    },
    reset() {
      buffer = "";
    },
  };
}

/** A scanned or typed code: control characters removed, trimmed, bounded. */
export function normalizeScan(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, SCAN_MAX_LENGTH);
}

// --- the lock PIN -----------------------------------------------------------------------------

/** 4 to 8 digits. */
export const PIN_PATTERN = /^\d{4,8}$/;
const PIN_ITERATIONS = 150_000;

/** What is kept on the device: a salted PBKDF2 hash, never the PIN. */
export interface PinRecord {
  salt: string;
  hash: string;
  iterations: number;
}

const toHex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) =>
  new Uint8Array((h.match(/.{2}/g) ?? []).map((x) => Number.parseInt(x, 16)));

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return toHex(bits);
}

/** A record for a new PIN (fresh random salt). */
export async function createPinRecord(pin: string): Promise<PinRecord> {
  if (!PIN_PATTERN.test(pin)) throw new Error("PIN must be 4 to 8 digits");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return {
    salt: toHex(salt.buffer as ArrayBuffer),
    hash: await derive(pin, salt, PIN_ITERATIONS),
    iterations: PIN_ITERATIONS,
  };
}

/** Whether `pin` is the one `record` was made from (compares every character, no early exit). */
export async function verifyPin(pin: string, record: PinRecord): Promise<boolean> {
  if (!PIN_PATTERN.test(pin)) return false;
  const got = await derive(pin, fromHex(record.salt), record.iterations);
  let diff = got.length ^ record.hash.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ (record.hash.charCodeAt(i) || 0);
  return diff === 0;
}

/** Whether a stored value is a usable record (it came from storage: never trust its shape). */
export function isPinRecord(v: unknown): v is PinRecord {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.salt === "string" &&
    /^[0-9a-f]{32}$/.test(r.salt) &&
    typeof r.hash === "string" &&
    /^[0-9a-f]{64}$/.test(r.hash) &&
    typeof r.iterations === "number" &&
    Number.isInteger(r.iterations) &&
    r.iterations >= 1000
  );
}

/** Wrong PINs allowed before the keypad waits. */
export const PIN_FREE_ATTEMPTS = 5;

/** How long the keypad is closed after `failures` wrong PINs in a row: 0 up to 4, then 30 s doubling, at most 5 min. */
export function lockoutMs(failures: number): number {
  if (failures < PIN_FREE_ATTEMPTS) return 0;
  return Math.min(5 * 60_000, 30_000 * 2 ** (failures - PIN_FREE_ATTEMPTS));
}

/** Idle time before the kiosk locks itself, per setting. */
export const KIOSK_IDLE_LOCK_MS = 2 * 60_000;

// --- finding today's session for a scanned athlete -------------------------------------------

export interface KioskSessionLike {
  eventId: string;
  cancelled?: boolean;
  canCheckIn: boolean;
  startsAt: string;
  arrivals: readonly {
    athleteId: string;
    name: string;
    state: string;
    hasMedicalAlert: boolean;
  }[];
}

export type Located =
  | { kind: "check_in"; eventId: string; athleteId: string; name: string; medical: boolean }
  | { kind: "already"; name: string }
  | { kind: "none" };

const NOT_YET = new Set(["expected", "arrived"]);
const IN = new Set(["checked_in", "in_session", "done", "picked_up"]);

/**
 * What a scan of `athleteId` should do against today's board: check them in to the earliest
 * session they still have to be checked in to; say "already" when they are in; else nothing today.
 * Sessions the caller can't check in to, and cancelled ones, don't count.
 */
export function locateArrival(sessions: readonly KioskSessionLike[], athleteId: string): Located {
  const mine = [...sessions]
    .filter((s) => !s.cancelled && s.canCheckIn)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .flatMap((s) => {
      const row = s.arrivals.find((a) => a.athleteId === athleteId);
      return row ? [{ s, row }] : [];
    });
  const open = mine.find((m) => NOT_YET.has(m.row.state));
  if (open)
    return {
      kind: "check_in",
      eventId: open.s.eventId,
      athleteId,
      name: open.row.name,
      medical: open.row.hasMedicalAlert,
    };
  const inside = mine.find((m) => IN.has(m.row.state));
  return inside ? { kind: "already", name: inside.row.name } : { kind: "none" };
}

/** The first name only: the station's screen faces the queue. */
export function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] ?? "";
}
