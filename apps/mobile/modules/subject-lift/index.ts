import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

/*
 * On-device subject lifting for the player-card photo (iOS 17+: Vision's
 * VNGenerateForegroundInstanceMaskRequest; Android: ML Kit Subject Segmentation). A local Expo module: it exists only in a
 * dev-client / store build made after it was added — in an older build (or Expo Go) the native module is missing and `liftSubject` resolves null, so the card falls
 * back to the original photo with a gradient mask.
 *
 */

interface SubjectLiftNative {
  isAvailable(): boolean;
  liftSubject(uri: string): Promise<string | null>;
}

const native =
  Platform.OS === "ios" || Platform.OS === "android"
    ? requireOptionalNativeModule<SubjectLiftNative>("SubjectLift")
    : null;

/** True when this build and OS can lift a subject on device. */
export function canLiftSubject(): boolean {
  try {
    return native?.isAvailable() ?? false;
  } catch {
    return false;
  }
}

/** A `file://` PNG of the subject on transparency, or null (unavailable / no subject found). */
export async function liftSubject(uri: string): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.liftSubject(uri);
  } catch {
    return null;
  }
}
