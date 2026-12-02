import { getRandomBytesAsync } from "expo-crypto";
import { File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";

import { expoDriver, openCipherDatabase } from "./cipher-driver.function";
import type { SecretStore } from "./key-vault.function";
import type { DatabaseHost } from "../../stores/data/store.store";

/*
 * The phone's store: SQLCipher through expo-sqlite (the `expo-sqlite` plugin with `useSQLCipher`
 * in `app.json`), its key in the keychain / keystore. A build without SQLCipher (Expo Go) gets a
 * database in memory instead (`memoryDatabaseHost`): it works for the session and nothing of it is
 * ever on the phone's disk.
 */

export const DATABASE_NAME = "oversight-store.db";

/** The keychain entry is this device's only, readable while the phone is unlocked, never backed up. */
const KEYCHAIN: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const nativeSecrets: SecretStore = {
  get: (name) => SecureStore.getItemAsync(name, KEYCHAIN),
  set: (name, value) => SecureStore.setItemAsync(name, value, KEYCHAIN),
  remove: (name) => SecureStore.deleteItemAsync(name, KEYCHAIN),
};

export const nativeRandom = (count: number) => getRandomBytesAsync(count);

function databaseFiles(): File[] {
  const directory: unknown = SQLite.defaultDatabaseDirectory;
  if (typeof directory !== "string") return [];
  return ["", "-wal", "-shm", "-journal"].map(
    (suffix) => new File(directory, `${DATABASE_NAME}${suffix}`),
  );
}

/** The encrypted file. */
export const cipherDatabaseHost: DatabaseHost = {
  open: (keyHex) => openCipherDatabase(SQLite, DATABASE_NAME, keyHex),
  async destroy() {
    const files = databaseFiles();
    const main = files[0];
    if (main?.exists) await SQLite.deleteDatabaseAsync(DATABASE_NAME);
    // What the engine left beside it (a journal) goes too.
    for (const file of files) if (file.exists) file.delete();
  },
};

/** A database in memory for a build with no cipher: gone when the app closes, never on disk. */
export const memoryDatabaseHost: DatabaseHost = {
  async open() {
    const db = await SQLite.openDatabaseAsync(":memory:", { useNewConnection: true });
    // Not a cipher: nothing reaches the disk, which is what the store's rule protects.
    return expoDriver(db, async () => "none (in memory, nothing on disk)");
  },
  async destroy() {
    /* nothing on disk */
  },
};
