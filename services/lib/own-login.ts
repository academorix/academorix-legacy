import { ageOn } from "@academorix/domain";

/*
 * G-1: an athlete's own login never reaches a record before the athlete is 13. People refuses to
 * link one below the floor; a login linked earlier (an academy once allowed 8) stays stored, and
 * so does the copy of it that safety, development, community and competition keep from people's
 * `athlete-updated` events. Every reader of such a copy asks here with the copy's own date of birth
 * instead of trusting the stored id, so the rule holds without waiting for the next event.
 */

/**
 * The youngest age at which an athlete may sign in as themself (owner, G-1). The floor of the
 * academy setting `minor.ownLogin.minAge` and a hard check of its own.
 */
export const OWN_LOGIN_MIN_AGE_FLOOR = 13;

/** Old enough for an own login today; an unreadable date of birth is not (fails closed). */
export const ownLoginAgeReached = (dateOfBirth: unknown, now: Date = new Date()): boolean => {
  const age = ageOn(String(dateOfBirth ?? "").slice(0, 10), now);
  return Number.isFinite(age) && age >= OWN_LOGIN_MIN_AGE_FLOOR;
};

/** A stored own-login user id as a reader may use it: null when there is none or the athlete is under 13. */
export const ownLoginOf = (
  userId: unknown,
  dateOfBirth: unknown,
  now: Date = new Date(),
): string | null => (userId && ownLoginAgeReached(dateOfBirth, now) ? (userId as string) : null);
