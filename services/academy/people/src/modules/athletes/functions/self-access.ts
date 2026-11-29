import { ownLoginAgeReached } from "../../../../../../lib/own-login";

/*
 * When an athlete's own login stops reaching their record: an archived athlete keeps the login
 * for the rest of the app, not the record (`left` is a legacy word for the same), and an athlete
 * under 13 never has one (G-1: the store listing is 13+), whatever an academy once set. One source
 * for `loadViewer` (access.ts) and for the `selfUserId` other services learn from people's events.
 */
export const NO_SELF_ACCESS = ["archived", "left"] as const;

// The floor and the age rule are shared with the services that keep a copy of the login.
export { OWN_LOGIN_MIN_AGE_FLOOR, ownLoginAgeReached } from "../../../../../../lib/own-login";

/** The athlete's own login as other services should see it: null once the athlete has left, or under 13. */
export const selfLoginOf = (
  x: { userId?: unknown; status: string; dateOfBirth: unknown },
  now: Date = new Date(),
): string | null =>
  (NO_SELF_ACCESS as readonly string[]).includes(x.status) ||
  !ownLoginAgeReached(x.dateOfBirth, now)
    ? null
    : ((x.userId as string | null | undefined) ?? null);
