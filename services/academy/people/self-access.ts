/*
 * When an athlete's own login stops reaching their record: an archived athlete keeps the login
 * for the rest of the app, not the record (`left` is a legacy word for the same). One source for
 * `loadViewer` (access.ts) and for the `selfUserId` other services learn from people's events.
 */
export const NO_SELF_ACCESS = ["archived", "left"] as const;

/** The athlete's own login as other services should see it: null once the athlete has left. */
export const selfLoginOf = (x: { userId?: unknown; status: string }): string | null =>
  (NO_SELF_ACCESS as readonly string[]).includes(x.status)
    ? null
    : ((x.userId as string | null | undefined) ?? null);
