import { invoke, isDesktop } from "./runtime";

/*
 * The check-in station's lock PIN (docs/adr/0023, spec 059 R4). The PIN lives in the shell: Rust
 * keeps a salted hash in the OS keychain, compares in constant time and counts wrong tries (five,
 * then a wait that doubles to five minutes, surviving a relaunch). The page only ever sends the
 * digits typed and gets "ok" or "wait N seconds" back. In a browser there is no shell, so there is
 * no lock to offer (`available: false`) and the station works without one.
 */
export interface PinStatus {
  /** The shell can hold a PIN (desktop app). */
  available: boolean;
  /** A PIN is set on this computer. */
  set: boolean;
  /** Seconds the keypad stays closed (0 = open). */
  retryAfter: number;
}

export interface PinVerdict {
  ok: boolean;
  retryAfter: number;
}

export async function pinStatus(): Promise<PinStatus> {
  if (!isDesktop()) return { available: false, set: false, retryAfter: 0 };
  try {
    const s = await invoke<{ set: boolean; retryAfter: number }>("kiosk_pin_status");
    return { available: true, set: s.set, retryAfter: s.retryAfter };
  } catch {
    // A keychain that can't be read must not lock the desk out of its own station.
    return { available: false, set: false, retryAfter: 0 };
  }
}

export const setPin = (pin: string): Promise<void> => invoke("kiosk_pin_set", { pin });

export const verifyPin = (pin: string): Promise<PinVerdict> =>
  invoke<PinVerdict>("kiosk_pin_verify", { pin });

/** Forget the PIN (sign-out). Never throws: there may be no shell or no PIN. */
export async function clearPin(): Promise<void> {
  if (!isDesktop()) return;
  await invoke("kiosk_pin_clear").catch(() => undefined);
}
