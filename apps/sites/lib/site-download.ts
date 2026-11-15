/*
 * A download section's PDF, served same-origin (wave 3f; domain site-blocks.ts `PublicSiteDownload`).
 *
 * The page links `/~dl/<key>` on the academy's own host. The Worker's route
 * (app/site-download/[key]/route.ts) asks the API (`GET /sites/download/<key>?host=`), which
 * decides (host → academy, the file is on the live site, stored and a clean PDF) and answers a 302
 * to a short-lived signed URL; the route follows it server side and streams the bytes, so the
 * visitor only talks to the academy's host and its cookies, address headers and referrer never
 * reach the bucket. An API that streams the PDF itself (200) is passed through the same checks.
 * Pure and dependency-free (scripts/site-v2.test.mjs loads this file directly).
 */

/** `dl_` + 8 to 40 URL-safe characters (= SITE_DOWNLOAD_KEY in @academorix/domain). */
const KEY = /^dl_[A-Za-z0-9_-]{8,40}$/;

export const isSiteDownloadKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

/** The same-origin path a page links. */
export const siteDownloadHref = (key: string): string => `/~dl/${encodeURIComponent(key)}`;

/** The API request for one file (the host is the only academy input). */
export function downloadApiUrl(origin: string, host: string, key: string): string {
  return `${origin.replace(/\/+$/, "")}/sites/download/${encodeURIComponent(key)}?${new URLSearchParams({ host })}`;
}

/** Twenty megabytes (= SITE_BLOCK_LIMITS.downloadBytes). */
const MAX_BYTES = 20 * 1024 * 1024;

/** A file name a visitor may save, else a plain one (`.pdf` always). */
export function safeFileName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  return n.length <= 120 && /^[\p{L}\p{N}][\p{L}\p{N} ._()-]*\.pdf$/iu.test(n) ? n : "download.pdf";
}

/**
 * The answer's headers, or null when the bytes must not be served (not a PDF, too big). Only the
 * type and length come from the bucket. Saved as a file (attachment) under its name, never shown
 * inline; cached five minutes at the CDN only when the API said the file is public.
 */
export function downloadResponseHeaders(
  apiAudience: string | null,
  contentType: string | null,
  contentLength: string | null,
  name: string | null,
): Headers | null {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/pdf") return null;
  const file = safeFileName(name);
  const ascii = file.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const h = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file)}`,
    "Cache-Control": apiAudience === "public" ? "public, max-age=300" : "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  if (contentLength && /^\d+$/.test(contentLength)) {
    if (Number(contentLength) > MAX_BYTES) return null;
    h.set("Content-Length", contentLength);
  }
  return h;
}

/**
 * The API's headers (marketing site-downloads.ts): its name, URI-encoded; an audience header may
 * say the file is public (the CDN may then keep it five minutes), else nothing is cached.
 */
export const DOWNLOAD_AUDIENCE_HEADER = "x-site-download-audience";
export const DOWNLOAD_NAME_HEADER = "x-site-download-name";
