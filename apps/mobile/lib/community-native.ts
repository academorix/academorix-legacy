import { requireOptionalNativeModule } from "expo";
import type * as ExpoVideoModule from "expo-video";

/*
 * The community needs native code this binary may not have: `expo-video` (clips, live) arrived
 * with the community. A binary built before it must never load the community's video screens —
 * importing `expo-video` there throws. The runtime version (app.json `version`, `appVersion`
 * policy) keeps such updates away from old binaries; this is the second guard.
 */
export const communityNativeReady = (): boolean => requireOptionalNativeModule("ExpoVideo") != null;

/** `expo-video`, or null on a binary without it. Loaded only after the check. */
export const expoVideo: typeof ExpoVideoModule | null = communityNativeReady()
  ? (require("expo-video") as typeof ExpoVideoModule)
  : null;
