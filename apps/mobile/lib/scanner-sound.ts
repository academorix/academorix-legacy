import { requireOptionalNativeModule } from "expo";
import type { AudioPlayer } from "expo-audio";

/*
 * The gate scanner's sounds (`frontDesk.scanner.feedback` = sound / soundHaptic, spec 057
 * V.28): a rising chime for a check-in, one mid note for "no session" / "refused", two low
 * notes for an unreadable code or a failed request. Short tones made for this app
 * (assets/sounds). The phone's mute switch is respected (expo-audio's default audio mode).
 */

export type ScanSound = "success" | "warning" | "error";

const SOURCES: Record<ScanSound, number> = {
  success: require("@/assets/sounds/scan-success.wav"),
  warning: require("@/assets/sounds/scan-warning.wav"),
  error: require("@/assets/sounds/scan-error.wav"),
};

// shortcut: a build made before expo-audio was added (an OTA reaches it under the appVersion
// runtime) has no ExpoAudio module, so the scanner stays silent there until the next store build.
const audio = requireOptionalNativeModule("ExpoAudio")
  ? (require("expo-audio") as typeof import("expo-audio"))
  : null;

const players = new Map<ScanSound, AudioPlayer>();

/** Plays one scanner sound; never throws (a sound must never block a check-in). */
export function playScanSound(kind: ScanSound): void {
  if (!audio) return;
  try {
    let player = players.get(kind);
    if (!player) {
      player = audio.createAudioPlayer(SOURCES[kind]);
      players.set(kind, player);
    }
    void player.seekTo(0).catch(() => undefined);
    player.play();
  } catch {
    /* no sound on this device */
  }
}
