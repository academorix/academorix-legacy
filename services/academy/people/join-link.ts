/**
 * The family invite link (ACA-2952: no code, token or secret in a URL path or query). While the platform
 * flag `identity.appLinksInFragment` is on, the token rides in the FRAGMENT (`<site>/join#token=…`),
 * which no server log, proxy or `Referer` sees; off (production until the app release that reads the
 * fragment is live), the older `<site>/join/<token>` that every installed app opens. Pure; tested.
 */
export function joinLink(siteUrl: string, token: string, inFragment: boolean): string {
  const site = siteUrl.replace(/\/+$/, "");
  return inFragment
    ? `${site}/join#${new URLSearchParams({ token }).toString()}`
    : `${site}/join/${encodeURIComponent(token)}`;
}
