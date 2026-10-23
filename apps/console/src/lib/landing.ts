/*
 * Links to the marketing site (apps/web). `VITE_LANDING_URL` points a preview or local build at
 * its own landing; production uses academorix.com.
 */
const LANDING_URL = (
  (import.meta.env.VITE_LANDING_URL as string | undefined) || "https://academorix.com"
).replace(/\/+$/, "");

/** An absolute landing URL for `path` ("/pricing", "/demo?plan=pro"). */
export function landingUrl(path: string): string {
  return `${LANDING_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * The one link to the mobile app (#31): iPhone → App Store, Android → Google Play, anything else
 * → the download page, decided by the landing's `/app` per environment. `VITE_APP_LINK_URL`
 * swaps in the short host (`https://go.academorix.com/app`) once `go.` is routed.
 */
export function appLinkUrl(): string {
  return (import.meta.env.VITE_APP_LINK_URL as string | undefined) || landingUrl("/app");
}
