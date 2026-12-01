/*
 * ACA-2990 (F20): the website's older credential links, `/auth/magic?token=…` and `/join/<token>`,
 * and the one switch that sends them to the fragment form (`/auth/magic#token=…`, `/join#token=…`).
 *
 * The switch is the build value `NEXT_PUBLIC_LINKS_IN_FRAGMENT` (`on` = on; anything else, or unset,
 * = off). It is OFF in production, with the platform flag `identity.appLinksInFragment` (services/id/identity
 * actions/app-link-flag.ts): an installed app build from before ACA-2952 reads only the query form of its
 * own scheme, and the page's button hands the app the form the page was opened with. While the switch is
 * off the pages behave as they did: the older link is shown as it is and keeps working. Once it is on, an
 * older link gets ONE redirect to the fragment form (the route's headers make it no-store, no-referrer;
 * next.config.mjs), and the page takes the fragment out of the address bar in the browser
 * (`takeFragmentToken`, fragment-token.ts). Pure: no `window`, no `process`.
 */

/** The build value that turns the redirect on. Unset = off; production leaves it unset. */
export const LINKS_IN_FRAGMENT_ENV = "NEXT_PUBLIC_LINKS_IN_FRAGMENT";

/**
 * Whether the website redirects an older credential link to the fragment form. Pass the literal
 * `process.env.NEXT_PUBLIC_LINKS_IN_FRAGMENT` (Next inlines only that exact expression at build time).
 */
export function websiteLinksInFragment(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "on";
}

/**
 * The shape the fragment page accepts for a join link (`JoinOpen`, join-open.tsx; the family invite's
 * token, or an academy's slug). A shorter or odder value stays on its path page, which still opens the
 * app, rather than landing on "this link is incomplete".
 */
export const FRAGMENT_JOIN_TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

/** The fragment form of a page: `<path>[?query]#token=<token>`; only the token goes in the fragment. */
export function fragmentLocation(
  path: string,
  token: string,
  query: Readonly<Record<string, string>> = {},
): string {
  const q = new URLSearchParams(query).toString();
  return `${path}${q ? `?${q}` : ""}#${new URLSearchParams({ token }).toString()}`;
}
