import { isPinRecord, type PinRecord } from "./kiosk-model";

/*
 * The kiosk's lock lives on the device (docs/adr/0021): a salted PBKDF2 hash of the PIN (never the
 * PIN) in localStorage, so a restart of the app still opens on the lock screen. Forgetting the PIN
 * is solved by signing out: signing in again clears it. No personal data.
 */
const KEY = "academorix.console.kiosk.pin";

export function readKioskPin(): PinRecord | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    return isPinRecord(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeKioskPin(record: PinRecord): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    /* storage blocked: the kiosk then asks for a PIN each launch */
  }
}

export function clearKioskPin(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
