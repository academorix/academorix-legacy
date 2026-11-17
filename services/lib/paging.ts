import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  tryFromPublicId,
  type CursorKey,
} from "@academorix/db";
import type { ErrorCode } from "@academorix/domain";

import { coded } from "./errors";

/*
 * One cursor helper for keyset-paged lists (newest first: sort value desc, id desc).
 *
 * It sits on the cursor format `@academorix/db` already has (`{ k, id }`, base64url JSON), so a
 * list moved to it keeps answering cursors a client already holds. It adds what each of the
 * dozen copies wrote out by hand: a bad cursor is `invalid_argument` with a message that says what
 * to do, the sort value and id are checked before they reach a query, and the next-page cursor is
 * built from the last row of the page.
 *
 *   const cursor = readCursor(req.cursor, { idKind: "campaign", timestamp: true });
 *   const rows = await em.find(Row, { ...(cursor ? { $or: keysetOr(cursor) } : {}) },
 *     { orderBy: { createdAt: "desc", id: "desc" }, limit: limit + 1 });
 *   return pageOf(rows, limit, (r) => ({ sort: r.createdAt, id: r.id }));
 */

type IdKind = Parameters<typeof tryFromPublicId>[0];
type SortValue = Date | string | number;

/** Longest cursor accepted. A real one is under 150 characters. */
export const MAX_CURSOR_LENGTH = 300;

const RESTART = "the cursor is not valid; restart the list from the first page";

export interface ReadCursorOptions {
  /** The catalogue code on the error. Default `invalid_cursor`. */
  code?: ErrorCode;
  /** The cursor's id must be a public id of this kind (`campaign`, `pickupEvent`, ...). */
  idKind?: IdKind;
  /** The sort value must be an ISO timestamp. */
  timestamp?: boolean;
}

/**
 * The cursor a client sent, or null when it sent none. A cursor that is too long, is not one we
 * made, has a sort value that is not a timestamp (when `timestamp`) or an id of the wrong kind
 * (when `idKind`) is `invalid_argument`.
 */
export function readCursor(
  raw: string | null | undefined,
  opts: ReadCursorOptions = {},
): CursorKey | null {
  if (!raw) return null;
  const bad = () => coded.invalidArgument(opts.code ?? "invalid_cursor", RESTART);
  if (raw.length > MAX_CURSOR_LENGTH) throw bad();
  let key: CursorKey | null;
  try {
    key = decodeCursor(raw);
  } catch {
    throw bad();
  }
  if (!key) return null;
  if (opts.timestamp && (typeof key.k !== "string" || Number.isNaN(Date.parse(key.k)))) throw bad();
  if (opts.idKind && tryFromPublicId(opts.idKind, key.id) === null) throw bad();
  return key;
}

/** The cursor for the row with this sort value and id. A Date is written as an ISO timestamp. */
export function cursorOf(sort: SortValue, id: string): string {
  return encodeCursor({ k: sort instanceof Date ? sort.toISOString() : sort, id });
}

export interface Page<T> {
  items: T[];
  /** Null on the last page. */
  nextCursor: string | null;
}

/**
 * Cuts the `limit + 1` rows a list fetched into a page. The extra row only says there is more;
 * the cursor comes from the last row that stays.
 */
export function pageOf<T>(
  rows: readonly T[],
  limit: number,
  keyOf: (row: T) => { sort: SortValue; id: string },
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  if (rows.length <= limit || last === undefined) return { items, nextCursor: null };
  const key = keyOf(last);
  return { items, nextCursor: cursorOf(key.sort, key.id) };
}

export interface KeysetOrOptions {
  /** The entity's sort field. Default `createdAt`. */
  sortField?: string;
  /** The entity's id field. Default `id`. */
  idField?: string;
  /** `date` turns the sort value into a Date (timestamp columns); `raw` keeps it. Default `date`. */
  sortAs?: "date" | "raw";
}

/**
 * The `$or` of a MikroORM where for "strictly before the cursor" in (sort desc, id desc) order:
 * `{ ...where, $or: keysetOr(cursor) }`. The caller has read the cursor with `readCursor`.
 */
export function keysetOr(
  cursor: CursorKey,
  opts: KeysetOrOptions = {},
): Array<Record<string, unknown>> {
  const sortField = opts.sortField ?? "createdAt";
  const idField = opts.idField ?? "id";
  const sort = opts.sortAs === "raw" ? cursor.k : new Date(String(cursor.k));
  return [{ [sortField]: { $lt: sort } }, { [sortField]: sort, [idField]: { $lt: cursor.id } }];
}

export interface KeysetSqlOptions {
  /** The id kind, to turn the cursor's public id into the row's uuid. */
  idKind: IdKind;
  /** Default `created_at`. */
  sortColumn?: string;
  /** Default `id`. */
  idColumn?: string;
  /** The SQL type of the sort column. Default `timestamptz`. */
  sortType?: "timestamptz" | "timestamp" | "bigint" | "text";
}

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * The raw-SQL form of the same predicate: `{ sql: "(created_at, id) < (?::timestamptz, ?::uuid)",
 * params: [sort, uuid] }`. Column names are checked (they come from the caller's code, never from
 * the request); values go in as parameters.
 */
export function keysetSql(
  cursor: CursorKey,
  opts: KeysetSqlOptions,
): { sql: string; params: [string, string] } {
  const sortColumn = opts.sortColumn ?? "created_at";
  const idColumn = opts.idColumn ?? "id";
  for (const c of [sortColumn, idColumn])
    if (!COLUMN.test(c)) throw new Error(`keysetSql: "${c}" is not a plain column name`);
  return {
    sql: `(${sortColumn}, ${idColumn}) < (?::${opts.sortType ?? "timestamptz"}, ?::uuid)`,
    params: [String(cursor.k), fromPublicId(opts.idKind, cursor.id)],
  };
}
