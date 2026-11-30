import * as ExpoHaptics from "expo-haptics";

/*
 * The one importer of expo-haptics (spec 057 V.24; `haptics.test.ts` checks it). Screens keep
 * `import * as Haptics from "@/src/functions/haptics.function"` with the same calls; the member's
 * `appearance.haptics` setting (`PreferencesSync`) turns every one of them off.
 */

export { ImpactFeedbackStyle, NotificationFeedbackType } from "expo-haptics";

let enabled = true;

export function setHapticsEnabled(on: boolean) {
  enabled = on;
}

export const impactAsync = (style?: ExpoHaptics.ImpactFeedbackStyle) =>
  enabled ? ExpoHaptics.impactAsync(style) : Promise.resolve();

export const notificationAsync = (type?: ExpoHaptics.NotificationFeedbackType) =>
  enabled ? ExpoHaptics.notificationAsync(type) : Promise.resolve();

export const selectionAsync = () => (enabled ? ExpoHaptics.selectionAsync() : Promise.resolve());
