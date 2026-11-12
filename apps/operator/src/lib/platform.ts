/*
 * Platform-wide controls (feature flags, the announcement banner): which actions apply. The
 * server accepts each write either way; these keep the console from offering a no-op, and from
 * replacing every academy's console without asking first.
 */

/** A flag has a platform-wide override to remove ("use default" undoes only that). */
export function hasOverride(flag: { override: unknown } | null): boolean {
  return flag?.override !== null && flag?.override !== undefined;
}

export interface AnnouncementLike {
  state: "operational" | "maintenance";
  message: string | null;
}

/** Something is showing to academies now (a banner or maintenance), so it can be removed. */
export function somethingShowing(a: AnnouncementLike): boolean {
  return a.state === "maintenance" || !!a.message?.trim();
}

/**
 * Publishing asks first when it turns maintenance on: every academy's console is replaced by
 * the maintenance screen. Saving maintenance again (a new message or end time) does not.
 */
export function publishNeedsConfirm(current: AnnouncementLike, next: AnnouncementLike): boolean {
  return next.state === "maintenance" && current.state !== "maintenance";
}
