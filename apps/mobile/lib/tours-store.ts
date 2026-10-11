import type { DeviceToursStore } from "@academorix/api/react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/*
 * Local copy of the Seen Records, keyed by the signed-in person (spec 053, 6.4–6.6). Story ids,
 * versions, outcomes and times only — nothing personal. It is the offline fallback beside the
 * server's `tours.seen` setting and is cleared on sign-out with the other per-user stores.
 */
const keyOf = (userId: string) => `academorix.tours.${userId}`;

export const toursStoreFor = (userId: string): DeviceToursStore => ({
  async get() {
    try {
      return JSON.parse((await AsyncStorage.getItem(keyOf(userId))) ?? "{}");
    } catch {
      return {};
    }
  },
  set: (seen) => AsyncStorage.setItem(keyOf(userId), JSON.stringify(seen)).catch(() => undefined),
  clear: () => AsyncStorage.removeItem(keyOf(userId)).catch(() => undefined),
});

export const clearToursStore = (userId: string | null | undefined): Promise<void> =>
  userId ? toursStoreFor(userId).clear() : Promise.resolve();
