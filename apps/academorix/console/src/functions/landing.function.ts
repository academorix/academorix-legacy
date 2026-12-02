/*
 * Links to the marketing site (apps/academorix/landing). `VITE_LANDING_URL` points a preview or local build at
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

/** The app smart link, marked with the platform the person picked (a QR code, a store button). */
export const phoneAppUrl = (platform: "ios" | "android"): string =>
  `${appLinkUrl()}?platform=${platform}`;

/**
 * Where the Mac and Windows installers are offered: the landing's download page. No installer
 * URL lives in the console: that page reads the one link source (apps/academorix/landing `APP_LINKS` + the
 * desktop release) and says "Coming soon" while no installer is public.
 */
export const desktopDownloadUrl = (): string => landingUrl("/download");

/**
 * Whether a production desktop installer is public (ACA-2627). `desktop-release.yml` publishes the
 * installers and `/release.json` on the download host; a build made after that sets
 * `VITE_DESKTOP_RELEASE_PUBLISHED=true`. Until then the console offers no desktop download (it
 * would only reach a page that says "Coming soon").
 */
export function desktopInstallerPublished(): boolean {
  const flag: unknown = import.meta.env.VITE_DESKTOP_RELEASE_PUBLISHED;
  return flag === "true";
}
