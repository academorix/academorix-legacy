import { requireOptionalNativeModule } from "expo";
import type * as ExpoAudio from "expo-audio";
import type { AudioPlayer } from "expo-audio";

/*
 * The gate scanner's sounds (`frontDesk.scanner.feedback` = `sound` / `soundHaptic`, spec 057
 * V.28): a rising chime for a check-in, one mid note for "no session" / "refused", two low notes
 * for an unreadable code or a failed request. Short tones synthesised for this app by
 * `scripts/generate-community-sounds.mjs` (no licensed audio).
 *
 * The phone's silent switch is respected (`playsInSilentMode: false`) and the sound mixes with
 * whatever else is playing. A sound never blocks or fails a check-in: every call is non-blocking
 * and never throws.
 */
export type ScanSound = "success" | "warning" | "error";

/** The bundled files, resolved only once the audio module is known to exist. */
const sources = (): Record<ScanSound, number> => ({
  success: require("../../assets/sounds/scan-success.wav"),
  warning: require("../../assets/sounds/scan-warning.wav"),
  error: require("../../assets/sounds/scan-error.wav"),
});

let players: Partial<Record<ScanSound, AudioPlayer>> | null = null;
let failed = false;

/** Builds the three players once. Null when this build has no audio module. */
function ensure(): Partial<Record<ScanSound, AudioPlayer>> | null {
  if (failed) return null;
  if (players) return players;
  // A binary built before `expo-audio` has no native module: requiring the package there throws,
  // so check first (as `community-sound.ts` does). That build stays silent and only vibrates.
  if (requireOptionalNativeModule("ExpoAudio") == null) {
    failed = true;
    return null;
  }
  try {
    // Loaded on first use: a top-level import would stop an older binary from starting.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createAudioPlayer, setAudioModeAsync } = require("expo-audio") as typeof ExpoAudio;
    void setAudioModeAsync({
      playsInSilentMode: false,
      interruptionMode: "mixWithOthers",
      shouldPlayInBackground: false,
    }).catch(() => undefined);
    const files = sources();
    const built: Partial<Record<ScanSound, AudioPlayer>> = {};
    for (const kind of Object.keys(files) as ScanSound[])
      built[kind] = createAudioPlayer(files[kind]);
    players = built;
    return players;
  } catch {
    failed = true;
    return null;
  }
}

/** Warms the players before the first read, so the first chime isn't late. */
export function preloadScanSounds(): void {
  try {
    ensure();
  } catch {
    // never throws
  }
}

/** Plays one scanner sound from the start. */
export function playScanSound(kind: ScanSound): void {
  try {
    const player = ensure()?.[kind];
    if (!player) return;
    void player.seekTo(0).catch(() => undefined);
    player.play();
  } catch {
    // No sound on this device; the haptic and the result line still tell the result.
  }
}
