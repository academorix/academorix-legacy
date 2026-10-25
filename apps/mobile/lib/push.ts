import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Push notifications, behind an adapter so screens never import the native module directly.
 *
 * `expoPushAdapter` drives `expo-notifications`: the OS permission, the device token (APNs /
 * FCM — no Expo push service and no EAS project id are assumed) and a local test notification.
 * No APNs key exists yet, so nothing is sent from a server; in a dev build without a device
 * token (the simulator can't always get one) the token falls back to a clearly-marked local
 * one, so the primer and device registration still run end to end against the fixture API.
 */
export type PushPermission = "granted" | "denied" | "undetermined" | "unavailable";

export interface PushAdapter {
  /** Current OS permission without prompting. */
  getPermission(): Promise<PushPermission>;
  /** Shows the OS prompt (only ever after our primer); Android's channel takes `channelName`. */
  requestPermission(channelName?: string): Promise<PushPermission>;
  /** Device token to register with the API; null when not granted. */
  getToken(): Promise<string | null>;
  /** Fires a local notification (dev and QA); false when not permitted. */
  sendTestNotification(input?: {
    title?: string;
    body?: string;
    delaySeconds?: number;
  }): Promise<boolean>;
  platform: "ios" | "android" | "web";
}

const platform = (
  Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web"
) as PushAdapter["platform"];

// Show banners while the app is open too — the inbox is the record, the banner is the nudge.
if (platform !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function toPermission(p: Notifications.NotificationPermissionsStatus): PushPermission {
  if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL)
    return "granted";
  if (p.status === "denied") return "denied";
  return "undetermined";
}

const expoPushAdapter: PushAdapter = {
  platform,
  async getPermission() {
    return toPermission(await Notifications.getPermissionsAsync());
  },
  async requestPermission(channelName) {
    if (platform === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        // The caller passes the app-language name; English only when none is given.
        name: channelName ?? "Academy updates", // i18n-ignore: fallback, callers pass t("mobile.push.channelName")
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    return toPermission(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      }),
    );
  },
  async getToken() {
    if ((await this.getPermission()) !== "granted") return null;
    try {
      const token = await Notifications.getDevicePushTokenAsync();
      if (typeof token.data === "string" && token.data) return token.data;
    } catch {
      // No APNs/FCM registration (simulator, no push entitlement yet): fall through.
    }
    return __DEV__ ? `local-dev-${platform}-${Device.modelId ?? "device"}` : null;
  },
  async sendTestNotification(input = {}) {
    if ((await this.getPermission()) !== "granted") return false;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: input.title ?? "Academorix",
        body: input.body ?? "Notifications are on. You'll hear about schedule changes here.", // i18n-ignore: fallback, callers pass t("mobile.push.testBody")
        data: { url: "/notifications" },
      },
      trigger: input.delaySeconds
        ? {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: input.delaySeconds,
          }
        : null,
    });
    return true;
  },
};

const unavailablePushAdapter: PushAdapter = {
  platform,
  getPermission: async () => "unavailable",
  requestPermission: async () => "unavailable",
  getToken: async () => null,
  sendTestNotification: async () => false,
};

export const push: PushAdapter = platform === "web" ? unavailablePushAdapter : expoPushAdapter;

/** Whether the user dismissed our primer ("Not now") — we don't nag again for 14 days. */
const PRIMER_KEY = "academorix.push.primerDismissedAt";
export async function primerDismissedRecently(now = Date.now()): Promise<boolean> {
  const at = Number((await SecureStore.getItemAsync(PRIMER_KEY).catch(() => null)) ?? 0);
  return at > 0 && now - at < 14 * 86_400_000;
}
export async function dismissPrimer(now = Date.now()): Promise<void> {
  await SecureStore.setItemAsync(PRIMER_KEY, String(now)).catch(() => undefined);
}
