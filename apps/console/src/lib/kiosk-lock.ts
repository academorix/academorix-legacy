/*
 * The check-in station's PIN lock (backlog 3D.7, ADR 0036).
 *
 * A screen lock for a shared front-desk machine, not a second account: the person is already
 * signed in, the PIN only keeps a passer-by out of the station while it is unattended. It lives
 * on the device, per signed-in member and academy, as a salted PBKDF2 hash (never the PIN, nor
 * its length) with the idle timeout and the miss counter (AGENTS.md PII table, desktop row).
 * Nothing about it reaches the server, a log or analytics.
 *
 * Five wrong tries lock the station for 5 minutes (spec 059 R4.2), and so does each further miss
 * until the tenth, which ends the session: the member must sign in again (the PIN record is cleared
 * once the server has ended the session, not by the miss itself).
 * "Forgot PIN" is the same path — signing out clears it, and the next sign-in sets a new one.
 */

/** The slice of `Storage` the lock uses (so a test can hand in a map). */
export interface LockStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 8;
export const IDLE_CHOICES = [1, 2, 5, 10, 15] as const;
export type IdleMinutes = (typeof IDLE_CHOICES)[number];
export const DEFAULT_IDLE_MINUTES: IdleMinutes = 2;
/** Misses before the member is signed out. */
export const MAX_FAILURES = 10;
/** Misses allowed before attempts are refused for a while. */
const FREE_FAILURES = 4;
export const COOLDOWN_MS = 5 * 60_000;
export const PBKDF2_ITERATIONS = 120_000;

export interface PinRecord {
  v: 1;
  /** base64 */
  salt: string;
  /** base64 */
  hash: string;
  iterations: number;
  idleMinutes: IdleMinutes;
  failures: number;
  /** Epoch ms until which no attempt is checked; 0 when none. */
  lockedUntil: number;
}

export const pinStorageKey = (userId: string, tenantId: string) =>
  `academorix.kiosk.lock.v1:${userId}:${tenantId}`;

export const isIdleMinutes = (n: unknown): n is IdleMinutes =>
  (IDLE_CHOICES as readonly unknown[]).includes(n);

export const isPinShape = (pin: string): boolean =>
  new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(pin);

/** A PIN anyone would try first: one digit repeated (1111) or a run (1234, 4321). */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const step = d[1]! - d[0]!;
  return Math.abs(step) === 1 && d.every((n, i) => i === 0 || n - (d[i - 1] ?? 0) === step);
}

/** How long to refuse attempts after the `failures`-th miss in a row. */
export function cooldownMs(failures: number): number {
  return failures > FREE_FAILURES ? COOLDOWN_MS : 0;
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const subtle = globalThis.crypto.subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return toB64(new Uint8Array(bits));
}

/** Constant-time string compare (the hashes are the same length). */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parse(raw: string | null): PinRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<PinRecord>;
    if (
      r.v !== 1 ||
      typeof r.salt !== "string" ||
      typeof r.hash !== "string" ||
      typeof r.iterations !== "number" ||
      !isIdleMinutes(r.idleMinutes) ||
      typeof r.failures !== "number" ||
      typeof r.lockedUntil !== "number"
    )
      return null;
    return r as PinRecord;
  } catch {
    return null;
  }
}

const write = (storage: LockStorage, key: string, record: PinRecord) =>
  storage.setItem(key, JSON.stringify(record));

/** The stored lock, or null when this device has none (or it is unreadable). */
export const readPin = (storage: LockStorage, key: string): PinRecord | null =>
  parse(storage.getItem(key));

export const clearPin = (storage: LockStorage, key: string) => storage.removeItem(key);

/** Sets (or replaces) the PIN. The caller has checked the shape; a weak PIN is refused here too. */
export async function savePin(
  storage: LockStorage,
  key: string,
  pin: string,
  idleMinutes: IdleMinutes,
  iterations = PBKDF2_ITERATIONS,
): Promise<PinRecord> {
  if (!isPinShape(pin) || isWeakPin(pin)) throw new Error("weak_pin");
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const record: PinRecord = {
    v: 1,
    salt: toB64(salt),
    hash: await derive(pin, salt, iterations),
    iterations,
    idleMinutes,
    failures: 0,
    lockedUntil: 0,
  };
  write(storage, key, record);
  return record;
}

/** Changes the idle timeout, keeping the PIN. */
export function saveIdleMinutes(
  storage: LockStorage,
  key: string,
  idleMinutes: IdleMinutes,
): PinRecord | null {
  const record = readPin(storage, key);
  if (!record) return null;
  const next = { ...record, idleMinutes };
  write(storage, key, next);
  return next;
}

export type VerifyResult =
  | { ok: true }
  /** Wrong PIN. `signOut` once the last miss was used; `retryAt` while attempts are slowed. */
  | { ok: false; reason: "wrong"; failures: number; retryAt: number | null; signOut: boolean }
  /** Still cooling down from earlier misses: the PIN was not checked. */
  | { ok: false; reason: "cooldown"; retryAt: number }
  /** No PIN on this device. */
  | { ok: false; reason: "none" };

export async function verifyPin(
  storage: LockStorage,
  key: string,
  pin: string,
  now: number,
): Promise<VerifyResult> {
  const record = readPin(storage, key);
  if (!record) return { ok: false, reason: "none" };
  // The tenth miss ended the lock's tries for good: no PIN is checked again, and only the sign-out
  // (which clears the record) follows (review S2).
  if (lockExhausted(record))
    return { ok: false, reason: "wrong", failures: record.failures, retryAt: null, signOut: true };
  if (record.lockedUntil > now)
    return { ok: false, reason: "cooldown", retryAt: record.lockedUntil };

  // Count the try BEFORE the slow hash, in one synchronous read-then-write (review S3). Another tab
  // submitting while this one waits for PBKDF2 then reads the already-counted record, so parallel
  // tabs cannot all test a PIN against the same count. A right PIN puts the count back below.
  const failures = record.failures + 1;
  // The record stays at the tenth miss until the caller has ended the session on the server
  // (`endStationSession` clears it then): it counts the miss and refuses further tries (P6, S2).
  const exhausted = failures >= MAX_FAILURES;
  const wait = exhausted ? COOLDOWN_MS : cooldownMs(failures);
  const lockedUntil = wait ? now + wait : 0;
  write(storage, key, { ...record, failures, lockedUntil });

  const hash = await derive(pin, fromB64(record.salt), record.iterations);
  if (sameHash(hash, record.hash)) {
    // A right PIN clears the miss it was counted as (and any earlier ones).
    write(storage, key, { ...record, failures: 0, lockedUntil: 0 });
    return { ok: true };
  }
  return {
    ok: false,
    reason: "wrong",
    failures,
    retryAt: exhausted ? null : lockedUntil || null,
    signOut: exhausted,
  };
}

/** Ten misses were made: the record only waits for the sign-out to clear it. */
export const lockExhausted = (record: Pick<PinRecord, "failures">): boolean =>
  record.failures >= MAX_FAILURES;

export type ChangePinResult = { ok: true; record: PinRecord } | Exclude<VerifyResult, { ok: true }>;

/**
 * Replaces the PIN, but only for someone who knows the current one: the old PIN is checked here
 * (a miss counts like one at the lock screen), so the station's settings can't lock staff out.
 */
export async function changePin(
  storage: LockStorage,
  key: string,
  oldPin: string,
  newPin: string,
  now: number,
  iterations = PBKDF2_ITERATIONS,
): Promise<ChangePinResult> {
  const checked = await verifyPin(storage, key, oldPin, now);
  if (!checked.ok) return checked;
  const record = readPin(storage, key);
  if (!record) return { ok: false, reason: "none" };
  return {
    ok: true,
    record: await savePin(storage, key, newPin, record.idleMinutes, iterations),
  };
}

/*
 * Setting a PIN is allowed only when the person opened the station on purpose, from the console
 * while signed in ("Check-in station"). That press leaves a short-lived note on the device. A
 * station that finds no PIN and no note (site data cleared, or a typed address) signs out
 * instead of offering "Set a PIN" to whoever is standing there (review L2).
 */
const ENTRY_KEY = "academorix.kiosk.entry.v1";
export const ENTRY_TTL_MS = 10 * 60_000;

export function markStationEntry(storage: LockStorage, now: number): void {
  storage.setItem(ENTRY_KEY, String(now));
}

export function hasFreshStationEntry(storage: LockStorage, now: number): boolean {
  const at = Number(storage.getItem(ENTRY_KEY));
  return Number.isFinite(at) && at > 0 && at <= now && now - at <= ENTRY_TTL_MS;
}

export function clearStationEntry(storage: LockStorage): void {
  storage.removeItem(ENTRY_KEY);
}

/**
 * A station with no PIN record must be signed out, unless it was just opened on purpose. A record
 * that already made ten misses counts as gone too: it signs out and never shows the PIN pad (S2).
 */
export function lockRecordMissing(storage: LockStorage, key: string, now: number): boolean {
  const record = readPin(storage, key);
  if (record !== null) return lockExhausted(record);
  return !hasFreshStationEntry(storage, now);
}

/*
 * "A station is open on this device" (review N3): set while the station is mounted with a PIN,
 * cleared only by the PIN-checked exit or a completed sign-out. While it is set the console's route
 * gate sends every other route to the station, so Back from an error page, a reload followed by
 * Back, a typed address and a new tab all land on the station's lock screen.
 */
const OPEN_KEY = "academorix.kiosk.open.v1";

/**
 * The flag names whose station it is: the `pinStorageKey` of the member and academy that opened it
 * (review P2). Someone else signing in on this browser is not held at a station they didn't open.
 */
export function markStationOpen(storage: LockStorage, owner: string): void {
  storage.setItem(OPEN_KEY, owner);
}

/** A station is open on this device for `owner` (the signed-in member and academy). */
export function isStationOpenFor(storage: LockStorage, owner: string): boolean {
  return storage.getItem(OPEN_KEY) === owner;
}

/** The member id inside an owner key (`pinStorageKey`: `…:<userId>:<tenantId>`), or null. */
export function ownerUserId(owner: string): string | null {
  const parts = owner.split(":");
  return parts.length >= 3 ? (parts[parts.length - 2] ?? null) : null;
}

/** Whoever the flag names (the owner key), or null when no station is open on this device. */
export function openStationOwner(storage: LockStorage): string | null {
  return storage.getItem(OPEN_KEY);
}

export function clearStationOpen(storage: LockStorage): void {
  storage.removeItem(OPEN_KEY);
}

/*
 * "Forgot the PIN" signs the member out, so it is not offered on a fresh lock screen (review P1):
 * only once five wrong tries have started the cooldown. Before that, a passer-by has nothing to
 * press that ends the lock.
 */
export const FORGOT_PIN_AFTER_FAILURES = FREE_FAILURES + 1;
/**
 * Offered only after five wrong tries AND once the first cooldown has run out (`lockedUntil` is the
 * record's own, so a reload doesn't shorten it): a passer-by who has hit the cooldown can't end the
 * lock while it is still counting down either (R2).
 */
export const forgotPinOffered = (failures: number, lockedUntil: number, now: number): boolean =>
  failures >= FORGOT_PIN_AFTER_FAILURES && lockedUntil <= now;

/*
 * A station sign-out leaves a device note until someone signs in by hand (review P1). While it is
 * set, the sign-in page offers no automatic sign-in (Google One Tap, the passkey autofill): the
 * station's browser may hold a Google session or a passkey that would otherwise turn "Forgot the
 * PIN" into "continue as the staff member".
 */
const SIGNED_OUT_KEY = "academorix.kiosk.signedOut.v1";

export function markStationSignOut(storage: LockStorage): void {
  storage.setItem(SIGNED_OUT_KEY, "1");
}
export const hasStationSignOutNote = (storage: LockStorage): boolean =>
  storage.getItem(SIGNED_OUT_KEY) === "1";
export function clearStationSignOutNote(storage: LockStorage): void {
  storage.removeItem(SIGNED_OUT_KEY);
}
