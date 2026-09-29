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
