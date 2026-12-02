import { sha256Hex } from "@academorix/oversight-api";

import type { DeviceFiles } from "../../functions/device/files.function";
import { blob, int, text, type SqlDriver, type SqlRow } from "../../functions/data/sql.function";

/*
 * Files kept on the phone until they are sent (a photo of a place for a visit's evidence), inside
 * the encrypted store: the bytes are a column of the SQLCipher file, never a file of their own.
 * Each keeps its SHA-256, which the upload sends (`createUpload`) and the server checks.
 *
 * `importFrom` takes a file the camera wrote to the app's cache, keeps it here and deletes the
 * original, so nothing of it stays on the phone in the clear.
 */

/** The most one file may hold (a photo; anything larger is not kept on the phone). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const CONTENT_TYPE = /^[a-z]+\/[a-z0-9.+-]+$/;

export interface StoredFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  sha256: string;
  createdAt: number;
}

export class FileStoreError extends Error {
  readonly code: "too_large" | "empty" | "bad_type" | "bad_name";
  constructor(code: FileStoreError["code"], message: string) {
    super(message);
    this.name = "FileStoreError";
    this.code = code;
  }
}

export interface FileStore {
  put(input: { name: string; contentType: string; bytes: Uint8Array }): Promise<StoredFile>;
  /** Reads a file from the phone into the store and deletes the original. */
  importFrom(
    files: DeviceFiles,
    uri: string,
    meta: { name: string; contentType: string },
  ): Promise<StoredFile>;
  get(id: string): Promise<{ file: StoredFile; bytes: Uint8Array } | null>;
  list(): Promise<StoredFile[]>;
  remove(id: string): Promise<void>;
  totalBytes(): Promise<number>;
}

function fileOf(row: SqlRow): StoredFile {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    contentType: text(row, "content_type"),
    size: int(row, "size"),
    sha256: text(row, "sha256"),
    createdAt: int(row, "created_at"),
  };
}

export function createFileStore(
  db: SqlDriver,
  deps: { newId: () => string; now: () => number },
): FileStore {
  const store: FileStore = {
    async put({ name, contentType, bytes }) {
      if (bytes.length === 0) throw new FileStoreError("empty", "The file is empty.");
      if (bytes.length > MAX_FILE_BYTES)
        throw new FileStoreError("too_large", "The file is too large to keep on the phone.");
      if (!CONTENT_TYPE.test(contentType))
        throw new FileStoreError("bad_type", "The file's type is not one the app knows.");
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 200 || /[\\/]/.test(trimmed))
        throw new FileStoreError("bad_name", "The file's name is not one the app can keep.");
      const file: StoredFile = {
        id: deps.newId(),
        name: trimmed,
        contentType,
        size: bytes.length,
        sha256: sha256Hex(bytes),
        createdAt: deps.now(),
      };
      await db.run(
        `INSERT INTO files (id, name, content_type, size, sha256, bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [file.id, file.name, file.contentType, file.size, file.sha256, bytes, file.createdAt],
      );
      return file;
    },

    async importFrom(files, uri, meta) {
      const bytes = await files.read(uri);
      const file = await store.put({ ...meta, bytes });
      // Kept in the store first, then the clear copy goes: a failure in between leaves both, never neither.
      await files.remove(uri);
      return file;
    },

    async get(id) {
      const rows = await db.all("SELECT * FROM files WHERE id = ?", [id]);
      const row = rows[0];
      if (!row) return null;
      return { file: fileOf(row), bytes: blob(row, "bytes") };
    },

    async list() {
      const rows = await db.all(
        "SELECT id, name, content_type, size, sha256, created_at FROM files ORDER BY created_at, id",
      );
      return rows.map(fileOf);
    },

    async remove(id) {
      await db.run("DELETE FROM files WHERE id = ?", [id]);
    },

    async totalBytes() {
      const rows = await db.all("SELECT coalesce(sum(size), 0) AS n FROM files");
      const row = rows[0];
      return row ? int(row, "n") : 0;
    },
  };
  return store;
}
