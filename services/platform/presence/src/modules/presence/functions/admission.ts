import type { RoomType } from "@academorix/collaboration";

/*
 * Room type → its owner's internal read check. Presence never decides read access itself; a
 * type with no entry here (household, register today) is refused, which the hub answers as
 * `not_found`.
 */
export type RecordAccessCheck = (id: string) => Promise<{ readable: boolean }>;

export function admitter(checks: Partial<Record<RoomType, RecordAccessCheck>>) {
  return async (type: RoomType, id: string): Promise<boolean> => {
    const check = checks[type];
    return check ? (await check(id)).readable === true : false;
  };
}
