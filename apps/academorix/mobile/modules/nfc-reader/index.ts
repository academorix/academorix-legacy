import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

/*
 * Reads the UID of an NFC band / card at a gate (blueprint §13.7, owner decision D-8).
 * iOS: Core NFC (`NFCTagReaderSession`, the system "Ready to Scan" sheet). Android: the
 * platform `NfcAdapter` in reader mode while the gate screen waits. A local Expo module: it
 * exists only in a dev-client / store build made after it was added — in an older build (or
 * Expo Go, or a phone without NFC) `canReadNfc` is false and the screen offers the QR fallback.
 *
 * Only the tag's identifier is read — no NDEF payload, nothing written to the tag.
 */

interface NfcReaderNative {
  isAvailable(): boolean;
  /** Resolves the UID as upper-case hex, or null when cancelled / timed out. */
  readTagUid(prompt: string): Promise<string | null>;
  cancel(): Promise<void>;
}

const native =
  Platform.OS === "ios" || Platform.OS === "android"
    ? requireOptionalNativeModule<NfcReaderNative>("NfcReader")
    : null;

/** True when this build and phone can read NFC tags (and NFC is switched on, on Android). */
export function canReadNfc(): boolean {
  try {
    return native?.isAvailable() ?? false;
  } catch {
    return false;
  }
}

/**
 * Waits for one tag and resolves its UID (hex), or null when the person cancels / it times out.
 * `prompt` is the iOS sheet's text; Android has no system sheet (the screen shows its own).
 * Rejects when the reader fails (tag moved away mid-read, NFC switched off).
 */
export async function readTagUid(prompt: string): Promise<string | null> {
  if (!native) return null;
  return native.readTagUid(prompt);
}

/** Stops waiting (screen left / gate changed). Safe to call when nothing is pending. */
export async function cancelNfcRead(): Promise<void> {
  try {
    await native?.cancel();
  } catch {
    // Nothing pending.
  }
}
