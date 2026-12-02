/*
 * Which of these users belong to two or more academies, one of them the caller's (spec 057 V.18):
 * the read behind identity's `multiAcademyMembers` (contacts.ts), which notifications asks once per
 * claim of pushes so a multi-academy member's push names the academy.
 *
 * Memberships can be read across academies only as the row's own user (membership-store.ts
 * `withUser`: the RLS policy admits the active tenant or `app.user_id`), so there is one short read
 * per user and no set query. Those reads used to run one after another: a claim of 25 emergency
 * pushes waited on 25 transactions in a row, about 0.4 to 1.5 s per hand-off call on a loaded box
 * (ACA-2630 r8, batched-delivery). They now run `MULTI_ACADEMY_READS_AT_ONCE` at a time, each the
 * same read as before, so the answer and the RLS rule are unchanged.
 *
 * Pure: the per-user read is passed in, so the bounds are tested without a database
 * (multi-academy-read.test.ts).
 */

/** At most this many users are answered per call; the rest are ignored (the endpoint's cap). */
export const MULTI_ACADEMY_MAX_USERS = 100;

/** Membership reads in flight at once for one call, never more. */
export const MULTI_ACADEMY_READS_AT_ONCE = 8;

/**
 * The users of `userIds` (first 100 distinct, in that order) with two or more active memberships,
 * one of them in `tenantId`. Reads each user's active memberships through `activeMembershipsOf`,
 * once per user, at most `atOnce` at a time. A failed read fails the call, as before; no read
 * starts after one has failed.
 *
 * @param userIds - user ids (`usr_…`), already validated by the caller.
 * @param tenantId - the caller's academy (`ten_…`).
 * @param activeMembershipsOf - one user's active memberships, read as that user.
 * @param atOnce - reads in flight at once (default {@link MULTI_ACADEMY_READS_AT_ONCE}).
 * @returns the multi-academy members of the caller's academy among `userIds`.
 */
export async function multiAcademyAmong(
  userIds: readonly string[],
  tenantId: string,
  activeMembershipsOf: (userId: string) => Promise<readonly { tenantId: unknown }[]>,
  atOnce: number = MULTI_ACADEMY_READS_AT_ONCE,
): Promise<string[]> {
  const ids = [...new Set(userIds)].slice(0, MULTI_ACADEMY_MAX_USERS);
  const multi = Array.from({ length: ids.length }, () => false);
  let next = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (failed || i >= ids.length) return;
      try {
        const rows = await activeMembershipsOf(ids[i]!);
        multi[i] = rows.length >= 2 && rows.some((m) => m.tenantId === tenantId);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  const workers = Math.min(Math.max(1, Math.floor(atOnce)), ids.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return ids.filter((_, i) => multi[i]);
}
