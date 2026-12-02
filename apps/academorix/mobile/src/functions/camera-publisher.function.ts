import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type { PublishTarget } from "./camera-phone-words.function";

/*
 * The phone's video sender (ACA-2830): sends the phone camera's picture to the academy's streaming provider over RTMPS
 * or SRT while the server says the phone records, and stops the moment it says otherwise. It is a native module
 * (`CameraPublisher`) that is NOT in this build yet: the package is fetched online and added to the native build
 * separately (an EAS build after it lands). Until then this resolves null, `cameraPublisherReady()` is false and the
 * Record screen says this app can't send video yet; nothing else changes. Same pattern as `modules/subject-lift`.
 *
 * The ingest address and key come only from `phoneState` while recording; they are handed to the native sender and
 * never stored, logged or shown.
 */

export interface CameraPublisherNative {
  /** True when this build and phone can send video. */
  isAvailable(): boolean;
  /** Start sending the back camera's picture (sound off) to `target`; resolves once the stream is up. */
  start(target: PublishTarget): Promise<void>;
  /** Stop sending at once (idempotent). */
  stop(): Promise<void>;
}

const native =
  Platform.OS === "ios" || Platform.OS === "android"
    ? requireOptionalNativeModule<CameraPublisherNative>("CameraPublisher")
    : null;

/** True when this build can send the phone's picture. */
export function cameraPublisherReady(): boolean {
  try {
    return native?.isAvailable() ?? false;
  } catch {
    return false;
  }
}

/** Start sending; false when this build has no sender or it refused. */
export async function startPublishing(target: PublishTarget): Promise<boolean> {
  if (!native) return false;
  try {
    await native.start(target);
    return true;
  } catch {
    return false;
  }
}

/** Stop sending (never throws). */
export async function stopPublishing(): Promise<void> {
  if (!native) return;
  try {
    await native.stop();
  } catch {
    // already stopped
  }
}
