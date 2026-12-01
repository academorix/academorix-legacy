/*
 * A download section's PDF, served same-origin (wave 3f; domain site-blocks.ts `PublicSiteDownload`).
 *
 * The page links `/~dl/<key>` on the academy's own host. The Worker's route
 * (src/app/site-download/[key]/route.ts) asks the API (`GET /sites/download/<key>?host=`), which
 * decides (host → academy, the file is on the live site, stored and a clean PDF) and answers a 302
 * to a short-lived signed URL; the route follows it server side and streams the bytes, so the
 * visitor only talks to the academy's host and its cookies, address headers and referrer never
 * reach the bucket. An API that streams the PDF itself (200) is passed through the same checks.
 * Pure and dependency-free (scripts/__tests__/site-v2.test.mjs loads this file directly).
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
export const MAX_BYTES = 20 * 1024 * 1024;

/**
 * The most bytes the route will pass on: the configured maximum (a plain whole number of bytes,
 * from `SITES_DOWNLOAD_MAX_BYTES`) when it is lower than the platform limit, else the platform
 * limit. A configured value can tighten the cap, never raise it above what the editor allows.
 */
export function downloadMaxBytes(configured?: string | null): number {
  const n = configured && /^\d{1,12}$/.test(configured.trim()) ? Number(configured.trim()) : 0;
  return n > 0 && n < MAX_BYTES ? n : MAX_BYTES;
}

/**
 * The body, cut off at `max` bytes. A response with no length (chunked) or a length that lies is
 * counted as it streams, never buffered: chunks pass straight through, and the first chunk that
 * would take the total past the cap stops the stream with an error (the visitor's download fails
 * and the upstream read is cancelled, so a file over the cap is never saved as if it were whole).
 */
export function capBytes(
  body: ReadableStream<Uint8Array>,
  max: number,
): ReadableStream<Uint8Array> {
  let seen = 0;
  const cap = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > max) {
        controller.error(new Error("download_too_large"));
        return;
      }
      controller.enqueue(chunk);
    },
  });
  return body.pipeThrough(cap);
}

/** A file name a visitor may save, else a plain one (`.pdf` always). */
export function safeFileName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  return n.length <= 120 && /^[\p{L}\p{N}][\p{L}\p{N} ._()-]*\.pdf$/iu.test(n) ? n : "download.pdf";
}

/**
 * The answer's headers, or null when the bytes must not be served (not a PDF, a declared length
 * over `maxBytes`). Only the type and length come from the bucket; a body with no declared length
 * is capped while it streams (`capBytes`). Saved as a file (attachment) under its name, never shown
 * inline; cached five minutes at the CDN only when the API said the file is public.
 */
export function downloadResponseHeaders(
  apiAudience: string | null,
  contentType: string | null,
  contentLength: string | null,
  name: string | null,
  maxBytes: number = MAX_BYTES,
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
    if (Number(contentLength) > maxBytes) return null;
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
