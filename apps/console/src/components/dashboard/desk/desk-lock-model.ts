import type { EffectiveSettingEntry } from "@academorix/api";

/*
 * The Desk's shared-desk lock (OD-7, row 4.40) in a browser: relock after the academy's idle
 * minutes (`frontDesk.sharedDesk.idleRelockMinutes`, default 2), unlock with the member's own
 * desk PIN. Only a salted SHA-256 of the PIN is kept, in this browser, per user; five misses
 * sign the desk out. Pure, so `scripts/desk-lock.test.mjs` imports it.
 */

export const MAX_MISSES = 5;
const MINUTE = 60_000;

/** The academy's idle relock, in ms (the decision's 2 minutes when unset or invalid). */
export function relockMs(entries: readonly Pick<EffectiveSettingEntry, "key" | "value">[] = []) {
  const v = entries.find((e) => e.key === "frontDesk.sharedDesk.idleRelockMinutes")?.value;
  return (typeof v === "number" && v > 0 ? v : 2) * MINUTE;
}

export const isIdle = (lastActive: number, now: number, ms: number) => now - lastActive >= ms;

/** 4–6 digits. */
export const validPin = (pin: string) => /^\d{4,6}$/.test(pin);

export interface PinRecord {
  salt: string;
  hash: string;
  misses: number;
}

const hex = (b: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  return hex(await globalThis.crypto.subtle.digest("SHA-256", data));
}

export async function newPinRecord(pin: string): Promise<PinRecord> {
  const salt = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await hashPin(pin, salt), misses: 0 };
}

/** The record after an unlock attempt: misses reset on a match; `signOut` once they run out. */
export async function tryPin(
  record: PinRecord,
  pin: string,
): Promise<{ ok: boolean; record: PinRecord; signOut: boolean }> {
  const ok = validPin(pin) && (await hashPin(pin, record.salt)) === record.hash;
  const misses = ok ? 0 : record.misses + 1;
  return { ok, record: { ...record, misses }, signOut: !ok && misses >= MAX_MISSES };
}

export function parsePinRecord(raw: string | null): PinRecord | null {
  try {
    const r = raw ? (JSON.parse(raw) as Partial<PinRecord>) : null;
    return r && typeof r.salt === "string" && typeof r.hash === "string"
      ? { salt: r.salt, hash: r.hash, misses: typeof r.misses === "number" ? r.misses : 0 }
      : null;
  } catch {
    return null;
  }
}
