/*
 * The live room's route parameter (walkthrough defect 7, COM-14). A "live now" push, a link or the
 * arrival journey can open `/community/live/<id>` with no id, a list of ids or a malformed one;
 * the room must show a calm state for those, never read them as an id. Pure: no React.
 */

/** A community live id as the server issues it: letters, digits, "_" and "-" only, bounded. */
const LIVE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** The live id out of an expo-router param (`string | string[] | undefined`), or null. */
export function liveRoomId(param: string | string[] | undefined | null): string | null {
  const raw = Array.isArray(param) ? (param.length === 1 ? param[0] : undefined) : param;
  return typeof raw === "string" && LIVE_ID.test(raw) ? raw : null;
}
