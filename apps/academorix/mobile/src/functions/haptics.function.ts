import * as ExpoHaptics from "expo-haptics";

/*
 * The one importer of expo-haptics (spec 057 V.24; `haptics.test.ts` checks it). Screens keep
 * `import * as Haptics from "@/src/functions/haptics.function"` with the same calls; the member's
 * `appearance.haptics` setting (`PreferencesSync`) turns every one of them off.
 */

export { AndroidHaptics, ImpactFeedbackStyle, NotificationFeedbackType } from "expo-haptics";

let enabled = true;

export function setHapticsEnabled(on: boolean) {
  enabled = on;
}

/** Whether the member's setting allows haptics (a sequence that is only haptics plans around it). */
export const hapticsEnabled = () => enabled;

/**
 * Android's own haptic constants (`View.performHapticFeedback`), which follow the system's touch
 * feedback setting; `impactAsync` on Android drives the vibrator directly and does not.
 */
export const performAndroidHapticsAsync = (type: ExpoHaptics.AndroidHaptics) =>
  enabled ? ExpoHaptics.performAndroidHapticsAsync(type) : Promise.resolve();

export const impactAsync = (style?: ExpoHaptics.ImpactFeedbackStyle) =>
  enabled ? ExpoHaptics.impactAsync(style) : Promise.resolve();

export const notificationAsync = (type?: ExpoHaptics.NotificationFeedbackType) =>
  enabled ? ExpoHaptics.notificationAsync(type) : Promise.resolve();

export const selectionAsync = () => (enabled ? ExpoHaptics.selectionAsync() : Promise.resolve());
