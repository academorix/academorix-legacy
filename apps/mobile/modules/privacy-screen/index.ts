import { requireOptionalNativeModule } from "expo";

/*
 * Hides the app's content in the Android recent-apps screen (spec 050 Requirement 17.2, row 4.33).
 *
 * Android takes the recents snapshot before JS hears "background", so the JS privacy cover
 * (`PrivacyCover`, lib/deep-link-runtime.tsx) can miss it there. This local Expo module asks the
 * system instead, while a covered screen is open: Android 13+ `setRecentsScreenshotEnabled(false)`
 * (recents shows a blank card; screenshots still work), older Android `FLAG_SECURE` (blank card,
 * and no screenshots or recordings of that screen). iOS needs nothing native: it sends "inactive"
 * before its snapshot and the JS cover is drawn in time.
 *
 * Android only, so on iOS and the web the native module is absent and every call is a no-op; a
 * binary built before this module was added behaves the same (the JS cover still runs).
 */

interface PrivacyScreenNative {
  setHiddenInRecents(hidden: boolean): Promise<boolean>;
}

const native = requireOptionalNativeModule<PrivacyScreenNative>("PrivacyScreen");

/** True when this binary can hide its content from the recent-apps screen natively. */
export function canHideInRecents(): boolean {
  return native !== null;
}

/**
 * Hides (true) or shows (false) the app's content in recent apps. Resolves true when the system
 * took the change, false when this build or OS has no native module or no activity right now.
 */
export async function setHiddenInRecents(hidden: boolean): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.setHiddenInRecents(hidden);
  } catch {
    return false;
  }
}
