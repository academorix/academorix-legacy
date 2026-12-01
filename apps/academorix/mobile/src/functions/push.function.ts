import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { createDeliveryLedger, deliveryIdOf, type TrayNotification } from "./push-dedupe.function";
import { easProjectId, isExpoPushToken } from "./push-token.function";

/**
 * Push notifications, behind an adapter so screens never import the native module directly.
 *
 * `expoPushAdapter` drives `expo-notifications`: the OS permission, the Expo push token and a
 * local test notification. The server sends through Expo's push service and accepts only Expo
 * push tokens (F-1), so the token is `getExpoPushTokenAsync` with the EAS project id from
 * app.json, never the raw APNs / FCM device token. In a dev build without a token (the
 * simulator can't always get one) it falls back to a clearly-marked local one, so the primer
 * and device registration still run end to end against the fixture API.
 */
export type PushPermission = "granted" | "denied" | "undetermined" | "unavailable";

export interface PushAdapter {
  /** Current OS permission without prompting. */
  getPermission(): Promise<PushPermission>;
  /** Shows the OS prompt (only ever after our primer). */
  requestPermission(): Promise<PushPermission>;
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

/**
 * The delivery ids this phone has shown (ACA-2252): the server resends a stuck emergency push once
 * with the same `data.deliveryId` and Expo has no idempotency key, so the second copy is dropped
 * here. Fails open: a storage error shows the alert.
 */
const deliveryLedger = createDeliveryLedger(AsyncStorage);

function trayItem(n: Notifications.Notification): TrayNotification {
  return { nid: n.request.identifier, date: n.date, data: n.request.content.data };
}

async function presentedTray(): Promise<TrayNotification[]> {
  const shown = await Notifications.getPresentedNotificationsAsync().catch(() => []);
  return shown.map(trayItem);
}

function dismissAll(nids: readonly string[]) {
  for (const nid of nids) void Notifications.dismissNotificationAsync(nid).catch(() => undefined);
}

/** Clears repeated pushes from the tray, keeping the first one shown (`PushRepeatGuard`). */
export async function dismissTrayRepeats(): Promise<void> {
  if (platform === "web") return;
  dismissAll(await deliveryLedger.sweep(await presentedTray()));
}

const SHOW: Notifications.NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: false,
  shouldSetBadge: false,
};
const HIDE: Notifications.NotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

// Show banners while the app is open too — the inbox is the record, the banner is the nudge —
// except a repeat of a push already shown (same delivery id), which is dropped.
if (platform !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const data = n.request.content.data;
      if (!deliveryIdOf(data)) return SHOW;
      const { repeat, dismiss } = await deliveryLedger.arrive(
        { data, nid: n.request.identifier },
        await presentedTray(),
      );
      dismissAll(dismiss);
      return repeat ? HIDE : SHOW;
    },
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
  async requestPermission() {
    if (platform === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "Academy updates",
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
      const projectId = easProjectId(Constants);
      if (projectId) {
        const token = await Notifications.getExpoPushTokenAsync({ projectId });
        if (isExpoPushToken(token.data)) return token.data;
      }
    } catch {
      // No APNs/FCM registration behind the Expo token (simulator, no push entitlement): fall through.
    }
    return __DEV__ ? `local-dev-${platform}-${Device.modelId ?? "device"}` : null;
  },
  async sendTestNotification(input = {}) {
    if ((await this.getPermission()) !== "granted") return false;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: input.title ?? "Academorix",
        body: input.body ?? "Notifications are on. You'll hear about schedule changes here.",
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
