/**
 * A copy replacing an expired / expiring / rejected record must be in date: for a type that
 * expires, the expiry has to be after today (a missing expiry counts as not in date).
 * `todayIso` is the day the sheet opened.
 */
export function replacementNotInDate(
  replaces: string | undefined,
  typeExpires: boolean,
  expiresOn: string | null,
  todayIso: string,
): boolean {
  return !!replaces && typeExpires && (expiresOn ?? "") <= todayIso;
}
