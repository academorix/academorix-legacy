import * as Location from "expo-location";
import { File } from "expo-file-system";
import * as Network from "expo-network";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { NetworkWatch } from "../outbox/runner.function";
import type { DeviceFiles } from "./files.function";
import {
  LOCATION_TIMEOUT_MS,
  usableFix,
  type LocationPermission,
  type LocationService,
} from "./location.function";
import { onlineOf } from "./network.function";
import { parsePushMessage, type PushPermission, type PushService } from "./push.function";

/*
 * The phone's own push, location, files and network behind the data layer's interfaces. Only a
 * device build uses them (`src/functions/data/services.function.ts`); the demo and the tests use the fakes. Nothing
 * here keeps what it reads: a position goes to the call that asked, a token to `registerPushDevice`.
 */

const permissionOf = (status: string): PushPermission & LocationPermission =>
  status === "granted" ? "granted" : status === "denied" ? "denied" : "undetermined";

export function createNativePush(): PushService {
  return {
    permission: async () => permissionOf((await Notifications.getPermissionsAsync()).status),
    requestPermission: async () =>
      permissionOf((await Notifications.requestPermissionsAsync()).status),
    async token() {
      const os = Platform.OS;
      if (os !== "ios" && os !== "android") return null;
      try {
        // The project's id comes from the app's config (EAS); without one there is no push.
        const token = await Notifications.getExpoPushTokenAsync();
        return { platform: os, token: token.data };
      } catch {
        return null;
      }
    },
    onMessage(listener) {
      const subscription = Notifications.addNotificationReceivedListener((notification) => {
        const message = parsePushMessage(notification.request.content.data);
        if (message) listener(message);
      });
      return () => subscription.remove();
    },
  };
}

export function createNativeLocation(): LocationService {
  return {
    permission: async () => permissionOf((await Location.getForegroundPermissionsAsync()).status),
    requestPermission: async () =>
      permissionOf((await Location.requestForegroundPermissionsAsync()).status),
    async current(options = {}) {
      if ((await Location.getForegroundPermissionsAsync()).status !== "granted") return null;
      const timeoutMs = options.timeoutMs ?? LOCATION_TIMEOUT_MS;
      let cancel: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((resolve) => {
        cancel = setTimeout(() => resolve(null), timeoutMs);
      });
      try {
        const read = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then(
          (p) => ({
            lng: p.coords.longitude,
            lat: p.coords.latitude,
            accuracyM: p.coords.accuracy ?? Number.POSITIVE_INFINITY,
            at: p.timestamp,
          }),
        );
        const fix = await Promise.race([read, timeout]);
        return usableFix(fix, Date.now(), options.maxAgeMs);
      } catch {
        return null;
      } finally {
        clearTimeout(cancel);
      }
    },
  };
}

export function createNativeFiles(): DeviceFiles {
  return {
    read: (uri) => new File(uri).bytes(),
    async remove(uri) {
      const file = new File(uri);
      if (file.exists) file.delete();
    },
    exists: async (uri) => new File(uri).exists,
  };
}

export function createNativeNetwork(): NetworkWatch {
  let online = true;
  const listeners = new Set<(online: boolean) => void>();
  const set = (next: boolean) => {
    if (next === online) return;
    online = next;
    for (const l of listeners) l(next);
  };
  void Network.getNetworkStateAsync().then(
    (state) => set(onlineOf(state)),
    () => undefined,
  );
  Network.addNetworkStateListener((state) => set(onlineOf(state)));
  return {
    isOnline: () => online,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
