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
