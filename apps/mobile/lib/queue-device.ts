/*
 * The device's offline-queue storage, shared by the queue runtime and sign-out (session.tsx) so
 * neither imports the other.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import { clearQueueStorage } from "./mutation-queue";
import { createQueueStorage, openQueueDatabase } from "./queue-storage";

// SQLite on device (lib/queue-storage.ts), migrating the AsyncStorage queue of older builds.
export const deviceQueueStorage = createQueueStorage(openQueueDatabase, {
  getItem: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
  removeItem: (key: string) => AsyncStorage.removeItem(key),
});

/** Sign-out only: an academy switch keeps the other academy's lane, paused (spec 054 D8). */
export const wipeOfflineQueue = () => clearQueueStorage(deviceQueueStorage);
