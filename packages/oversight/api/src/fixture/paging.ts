import { ApiError } from "../core/errors";

/*
 * Cursors of the fixture's lists. A cursor is opaque to a caller (it must be sent back as it
 * came, never read or built), and stable: the same position of the same list always has the same
 * cursor. The fixture keeps a position in the sorted list; a real server may keep a key. A
 * cursor that is not one of ours, or points past the end, answers `invalid_argument` (field
 * `cursor`), the same as the server would for a cursor it did not make.
 */

const PREFIX = "c1.";

export function encodeCursor(offset: number): string {
  return `${PREFIX}${btoa(`o:${offset}`).replace(/=+$/, "")}`;
}

/** The position a cursor stands for, `0` when none is sent. `length` is the list's length. */
export function decodeCursor(cursor: string | undefined, length = Infinity): number {
  if (cursor === undefined || cursor === "") return 0;
  const bad = () =>
    new ApiError("invalid_argument", "Unknown cursor.", [
      { field: "cursor", message: "Use the cursor the last page sent." },
    ]);
  if (!cursor.startsWith(PREFIX)) throw bad();
  let decoded: string;
  try {
    decoded = atob(cursor.slice(PREFIX.length));
  } catch {
    throw bad();
  }
  const m = /^o:(\d+)$/.exec(decoded);
  const offset = m ? Number(m[1]) : NaN;
  if (!Number.isInteger(offset) || offset > length) throw bad();
  return offset;
}
