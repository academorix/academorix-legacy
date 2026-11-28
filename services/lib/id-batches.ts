/*
 * Id lists across a service boundary that caps them (auth realm r4). A check that passes a list of
 * people or academies to another service must see every one of them: a silent slice answers for
 * the first ones only, and a guest or lockout check over the rest would then fail open (someone
 * not checked) or wrongly (someone with no address counted a guest).
 *
 *   inChunks       read an id list through a capped call, `cap` ids at a time, every answer kept
 *   withinCap      the unique ids, or a refusal (fail closed) when there are more than the cap
 *
 * The capped endpoints refuse a longer list (`withinCap`); their callers read in chunks
 * (`inChunks`), so an organization with more people or academies than one call takes is still
 * checked whole, and a caller that forgets is refused, never answered for the first ones only.
 */

/** At most this many ids per identity `userDirectory` call (identity/directory.ts). */
export const USER_DIRECTORY_MAX = 500;

/** At most this many academies per iam `academyPrivilegedHolders` call (the lockout read). */
export const LOCKOUT_ACADEMIES_MAX = 500;

/** At most this many academies per iam `guestForbiddenAcademyGrants` call (the sign-in read). */
export const SIGN_IN_ACADEMIES_MAX = 200;

/** At most this many academies per tenancy `academyOrganizations` call (the sign-in read). */
export const ACADEMY_ORGANIZATIONS_MAX = 500;

/** The unique ids, in first-seen order. */
export const uniqueIds = (ids: readonly string[]): string[] => [...new Set(ids)];

/**
 * Read `ids` through `read`, which answers at most `cap` of them per call: the unique ids go
 * `cap` at a time, one call after another, and every answer is kept.
 */
export async function inChunks<T>(
  ids: readonly string[],
  cap: number,
  read: (chunk: string[]) => Promise<T[]>,
): Promise<T[]> {
  if (!Number.isInteger(cap) || cap < 1) throw new RangeError("a chunk holds at least one id");
  const unique = uniqueIds(ids);
  const out: T[] = [];
  for (let i = 0; i < unique.length; i += cap) out.push(...(await read(unique.slice(i, i + cap))));
  return out;
}

/**
 * The unique ids when there are at most `cap` of them; otherwise `refuse()` is thrown, never a
 * slice (a check over a slice would pass the ids it left out).
 */
export function withinCap(ids: readonly string[], cap: number, refuse: () => Error): string[] {
  const unique = uniqueIds(ids);
  if (unique.length > cap) throw refuse();
  return unique;
}
