import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Push notifications, behind an adapter so screens never import a native module.
 *
 * `expo-notifications` is a native module and isn't in this build yet. Until it is, dev
 * builds use a simulated adapter (so the primer and registration can be exercised against
 * the fixture API) and release builds report `unavailable`. Follow-up: add
 * `expo-notifications`, implement `expoPushAdapter` with `getPermissionsAsync` /
 * `requestPermissionsAsync` / `getExpoPushTokenAsync`, and export it here — nothing else changes.
 */
export type PushPermission = "granted" | "denied" | "undetermined" | "unavailable";

export interface PushAdapter {
  /** Current OS permission without prompting. */
  getPermission(): Promise<PushPermission>;
  /** Shows the OS prompt (only ever after our primer). */
  requestPermission(): Promise<PushPermission>;
  /** Device token to register with the API; null when not granted. */
  getToken(): Promise<string | null>;
  platform: "ios" | "android" | "web";
}

const platform = (Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web") as PushAdapter["platform"];

const SIM_KEY = "academorix.push.simulated";
const simulatedPushAdapter: PushAdapter = {
  platform,
  async getPermission() {
    const v = await SecureStore.getItemAsync(SIM_KEY).catch(() => null);
    return v === "granted" || v === "denied" ? v : "undetermined";
  },
  async requestPermission() {
    await SecureStore.setItemAsync(SIM_KEY, "granted").catch(() => undefined);
    return "granted";
  },
  async getToken() {
    return (await this.getPermission()) === "granted" ? `simulated-${platform}-device` : null;
  },
};

const unavailablePushAdapter: PushAdapter = {
  platform,
  getPermission: async () => "unavailable",
  requestPermission: async () => "unavailable",
  getToken: async () => null,
};

export const push: PushAdapter = __DEV__ ? simulatedPushAdapter : unavailablePushAdapter;

/** Whether the user dismissed our primer ("Not now") — we don't nag again for 14 days. */
const PRIMER_KEY = "academorix.push.primerDismissedAt";
export async function primerDismissedRecently(now = Date.now()): Promise<boolean> {
  const at = Number((await SecureStore.getItemAsync(PRIMER_KEY).catch(() => null)) ?? 0);
  return at > 0 && now - at < 14 * 86_400_000;
}
export async function dismissPrimer(now = Date.now()): Promise<void> {
  await SecureStore.setItemAsync(PRIMER_KEY, String(now)).catch(() => undefined);
}
