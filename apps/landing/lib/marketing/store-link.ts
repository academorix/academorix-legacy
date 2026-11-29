/**
 * `/app` — the one link to share for the mobile app (backlog 11.16). Phones go straight to their
 * store listing; everything else (desktops, and the link-preview crawlers of iMessage, WhatsApp,
 * Slack, X …) lands on `/download`, whose Open Graph card is the preview people see.
 */
export type StoreUrls = { appStore?: string; googlePlay?: string };

/** Where `/app` sends a visitor with this User-Agent; `download` is the localized `/download`. */
export function storeLinkTarget(
  userAgent: string | null,
  stores: StoreUrls,
  download: string,
): string {
  const ua = userAgent ?? "";
  // iPadOS 13+ Safari reports a Mac UA; it gets /download, whose Smart App Banner offers the app.
  if (/iPhone|iPad|iPod/i.test(ua)) return stores.appStore ?? download;
  if (/Android/i.test(ua)) return stores.googlePlay ?? download;
  return download;
}

/** The platforms Academorix installs on, as `/download` names them. */
export type VisitorPlatform = "mac" | "windows" | "ios" | "android";

/**
 * The visitor's platform for `/download`'s first button, from the browser's own description of
 * itself; `null` when it has no Academorix app (Linux, ChromeOS, a crawler). iPadOS reports a
 * Mac, so a "Mac" with a touch screen is an iPad.
 */
export function detectPlatform(
  userAgent: string | null | undefined,
  maxTouchPoints = 0,
): VisitorPlatform | null {
  const ua = userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Macintosh|Mac OS X/i.test(ua)) return maxTouchPoints > 1 ? "ios" : "mac";
  if (/Windows/i.test(ua)) return "windows";
  return null;
}

/** Fired by a "notify me" / "join the beta" button so the form on the page ticks that device. */
export const BETA_PLATFORM_EVENT = "academorix:beta-platform";
