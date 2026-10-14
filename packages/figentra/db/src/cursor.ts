/*
 * Opaque keyset cursors. A cursor encodes the sort key of the last row returned
 * (`createdAt` + `id` by default); the next page is `(sort, id) < (cursor.sort, cursor.id)`.
 */

export interface CursorKey {
  /** Sort value (ISO timestamp, sequence number, …). */
  k: string | number;
  /** Tie-breaker: the row's public id. */
  id: string;
}

export function encodeCursor(key: CursorKey): string {
  return Buffer.from(JSON.stringify(key)).toString("base64url");
}

export function decodeCursor(cursor: string | null | undefined): CursorKey | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString()) as unknown;
    if (
      v &&
      typeof v === "object" &&
      "id" in v &&
      "k" in v &&
      typeof v.id === "string" &&
      (typeof v.k === "string" || typeof v.k === "number")
    )
      return { k: v.k, id: v.id };
  } catch {
    // fall through
  }
  throw new Error("Invalid cursor");
}

/** Clamp a requested page size to 1..100 (default 50). */
export function pageLimit(limit: number | null | undefined, fallback = 50): number {
  if (limit === undefined || limit === null || !Number.isFinite(limit)) return fallback;
  return Math.max(1, Math.min(100, Math.trunc(limit)));
}
