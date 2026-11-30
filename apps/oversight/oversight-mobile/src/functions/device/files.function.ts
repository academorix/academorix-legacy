/*
 * The phone's own files (a photo the camera just wrote to the app's cache), behind one interface:
 * the phone's (`native.ts`, expo-file-system) and a fake the tests and the demo use. The app
 * reads such a file once, into the encrypted store (`src/stores/data/file-store.store.ts`), and deletes it: no
 * photo stays on the phone in the clear.
 *
 * Pure: no React Native import here.
 */

export interface DeviceFiles {
  read(uri: string): Promise<Uint8Array>;
  /** Deletes the file; one that is already gone is not an error. */
  remove(uri: string): Promise<void>;
  exists(uri: string): Promise<boolean>;
}

export class DeviceFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceFileError";
  }
}

export interface FakeDeviceFiles extends DeviceFiles {
  /** Puts a file where the camera would have. */
  put(uri: string, bytes: Uint8Array): void;
  readonly uris: readonly string[];
}

export function createFakeDeviceFiles(): FakeDeviceFiles {
  const files = new Map<string, Uint8Array>();
  return {
    async read(uri) {
      const bytes = files.get(uri);
      if (!bytes) throw new DeviceFileError("The file is not on the phone.");
      return bytes.slice();
    },
    async remove(uri) {
      files.delete(uri);
    },
    async exists(uri) {
      return files.has(uri);
    },
    put(uri, bytes) {
      files.set(uri, bytes.slice());
    },
    get uris() {
      return [...files.keys()];
    },
  };
}
