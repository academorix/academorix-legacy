import { ageOn } from "@academorix/domain";

/*
 * When an athlete's own login stops reaching their record: an archived athlete keeps the login
 * for the rest of the app, not the record (`left` is a legacy word for the same), and an athlete
 * under 13 never has one (G-1: the store listing is 13+), whatever an academy once set. One source
 * for `loadViewer` (access.ts) and for the `selfUserId` other services learn from people's events.
 */
export const NO_SELF_ACCESS = ["archived", "left"] as const;

/**
 * The youngest age at which an athlete may sign in as themself (owner, G-1). The floor of the
 * academy setting `minor.ownLogin.minAge` and a hard check of its own: a login linked while an
 * academy allowed 8 reaches nothing until the athlete is 13.
 */
export const OWN_LOGIN_MIN_AGE_FLOOR = 13;

/** Old enough for an own login today; an unreadable date of birth is not (fails closed). */
export const ownLoginAgeReached = (dateOfBirth: unknown, now: Date = new Date()): boolean => {
  const age = ageOn(String(dateOfBirth ?? "").slice(0, 10), now);
  return Number.isFinite(age) && age >= OWN_LOGIN_MIN_AGE_FLOOR;
};

/** The athlete's own login as other services should see it: null once the athlete has left, or under 13. */
export const selfLoginOf = (
  x: { userId?: unknown; status: string; dateOfBirth: unknown },
  now: Date = new Date(),
): string | null =>
  (NO_SELF_ACCESS as readonly string[]).includes(x.status) ||
  !ownLoginAgeReached(x.dateOfBirth, now)
    ? null
    : ((x.userId as string | null | undefined) ?? null);
