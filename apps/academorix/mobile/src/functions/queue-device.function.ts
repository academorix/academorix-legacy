/*
 * The device's offline-queue storage, shared by the queue runtime and sign-out (session.tsx) so
 * neither imports the other.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import { wipeableQueueStorage } from "./mutation-queue.function";
import { createQueueStorage, openQueueDatabase } from "./queue-storage.function";

// SQLite on device (src/functions/queue-storage.function.ts), migrating the AsyncStorage queue of older builds.
const device = wipeableQueueStorage(
  createQueueStorage(openQueueDatabase, {
    getItem: (key: string) => AsyncStorage.getItem(key),
    setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
    removeItem: (key: string) => AsyncStorage.removeItem(key),
  }),
);

/** Storage for one queue instance; it stops writing once sign-out has wiped the queue. */
export const openDeviceQueueStorage = device.open;

/** Sign-out only: an academy switch keeps the other academy's lane, paused (spec 054 D8). */
export const wipeOfflineQueue = device.wipe;
