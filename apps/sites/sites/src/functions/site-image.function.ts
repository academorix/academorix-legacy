/*
 * Academy website pictures, served same-origin (sites revamp, content contract §2 and §5).
 *
 * A picture on a page is `/~img/<key>?w=<width>` on the academy's own host. The Worker's route
 * (src/app/site-image/[key]/route.ts) asks the API (`GET /sites/image?host=&key=&w=`), follows its
 * 302 to the short-lived signed URL server side and streams the bytes back, so the page's
 * `img-src 'self'` holds, no bucket host reaches the visitor, and the visitor's cookies, address
 * headers and referrer never reach the bucket. Pure and dependency-free (scripts/__tests__/site-image.test.mjs
 * loads this file directly).
 */

/** Widths of the variants for a picture on a page (= SITE_IMAGE_CONTENT_WIDTHS in @academorix/domain). */
export const SITE_IMAGE_CONTENT_WIDTHS = [480, 750, 960, 1600] as const;

/** The small variant for a person's picture drawn as an avatar (= SITE_IMAGE_AVATAR_WIDTH in @academorix/domain). */
export const SITE_IMAGE_AVATAR_WIDTH = 192;

/** The widths the API derives (= SITE_IMAGE_WIDTHS in @academorix/domain). */
export const SITE_IMAGE_WIDTHS = [SITE_IMAGE_AVATAR_WIDTH, ...SITE_IMAGE_CONTENT_WIDTHS] as const;
export type SiteImageWidth = (typeof SITE_IMAGE_WIDTHS)[number];

/** The same-origin path of every website picture. */
export const SITE_IMAGE_PATH = "/~img/";

/** `img_` (an academy's picture) or `stf_` (a coach's official photo) + 8 to 40 URL-safe characters. */
const KEY = /^(?:img|stf)_[A-Za-z0-9_-]{8,40}$/;

export const isSiteImageKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

/** The smallest page-picture width that covers `width` CSS pixels (the largest when none does). */
export function siteImageWidth(width: number): SiteImageWidth {
  const w = Number.isFinite(width) ? width : 0;
  return SITE_IMAGE_CONTENT_WIDTHS.find((x) => x >= w) ?? 1600;
}

/** The URL a component puts in `src`: the picture `key` at a width that covers `width` CSS pixels. */
export function siteImageSrc(key: string, width: number): string {
  return `${SITE_IMAGE_PATH}${encodeURIComponent(key)}?w=${siteImageWidth(width)}`;
}

/** Every page-picture width as a `srcset` ("…?w=480 480w, …"), up to the picture's own width. */
export function siteImageSrcSet(key: string, intrinsicWidth = 1600): string {
  const top = siteImageWidth(intrinsicWidth);
  return SITE_IMAGE_CONTENT_WIDTHS.filter((w) => w <= top)
    .map((w) => `${SITE_IMAGE_PATH}${encodeURIComponent(key)}?w=${w} ${w}w`)
    .join(", ");
}

/** A person's picture drawn as an avatar: the 192 variant (a 3x screen at 64 px or less). */
export function siteAvatarSrc(key: string): string {
  return `${SITE_IMAGE_PATH}${encodeURIComponent(key)}?w=${SITE_IMAGE_AVATAR_WIDTH}`;
}

/** The avatar's `srcset`: 192, and the smallest page width for a denser or larger drawing. */
export function siteAvatarSrcSet(key: string): string {
  return [SITE_IMAGE_AVATAR_WIDTH, SITE_IMAGE_CONTENT_WIDTHS[0]]
    .map((w) => `${SITE_IMAGE_PATH}${encodeURIComponent(key)}?w=${w} ${w}w`)
    .join(", ");
}

/** What the route asks for, or null for anything that can't be a picture (a 404, no API call). */
export function parseImageRequest(
  key: string | undefined,
  w: string | null,
): { key: string; w: SiteImageWidth } | null {
  if (!isSiteImageKey(key) || !w || !/^[1-9]\d{2,3}$/.test(w)) return null;
  const n = Number(w);
  return (SITE_IMAGE_WIDTHS as readonly number[]).includes(n)
    ? { key, w: n as SiteImageWidth }
    : null;
}

/** The API request for one picture (the host is the only academy input). */
export function imageApiUrl(origin: string, host: string, key: string, w: SiteImageWidth): string {
  const q = new URLSearchParams({ host, key, w: String(w) });
  return `${origin.replace(/\/+$/, "")}/sites/image?${q}`;
}

/**
 * Headers the route sends to the API: the visitor's address and the Worker's proof (the API
 * rate-limits per visitor and trusts the address only with the proof), never a cookie, an
 * authorization or anything else the visitor sent.
 */
export function apiRequestHeaders(
  ip: string | null | undefined,
  proof: string | null | undefined,
): Record<string, string> {
  const addr = ip?.trim();
  return addr && proof ? { "X-Forwarded-For": addr, "X-Academorix-Edge-Proof": proof } : {};
}

/** The API's header that says a picture is public (marketing site-images.ts `AUDIENCE_HEADER`). */
export const AUDIENCE_HEADER = "x-site-image-audience";

/**
 * Whether the route may follow the API's redirect: an https URL, or (local development only)
 * the API's own http origin, or another loopback port when the API itself is on loopback. Anything else (another scheme, a relative URL, a userinfo trick)
 * is refused.
 */
export function followableLocation(location: string | null, apiOrigin: string): URL | null {
  if (!location) return null;
  let u: URL;
  try {
    u = new URL(location);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol === "https:") return u;
  try {
    const api = new URL(apiOrigin);
    if (api.protocol !== "http:") return null;
    if (u.origin === api.origin) return u;
    // Local development only: the API runs on this machine, and so does its object store (Encore's
    // bucket emulator answers on another loopback port). Never another host, never a real network.
    return u.protocol === "http:" && LOOPBACK.has(api.hostname) && LOOPBACK.has(u.hostname)
      ? u
      : null;
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The image types a website picture is served as (the derived widths are WebP). */
const IMAGE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

/** Ten megabytes: no derived width comes near it. */
/** Ten megabytes: the most one picture answer carries (declared length, and counted while streaming). */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * The answer's headers, or null when the bytes must not be served (not an image type, too big).
 * Only the type and length come from the bucket; nothing else of its answer (no cookie, ETag,
 * bucket name or request id). `Cache-Control: public, max-age=300` (the CDN may keep it five
 * minutes) only when the API said the picture is public; else no store. A body with no declared
 * length, or one that lies, is cut off at the same cap while it streams (`capBytes` in the route).
 */
export function imageResponseHeaders(
  apiAudience: string | null,
  contentType: string | null,
  contentLength: string | null,
): Headers | null {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) return null;
  const h = new Headers({
    "Content-Type": type,
    "Cache-Control": apiAudience === "public" ? "public, max-age=300" : "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  if (contentLength && /^\d+$/.test(contentLength)) {
    if (Number(contentLength) > IMAGE_MAX_BYTES) return null;
    h.set("Content-Length", contentLength);
  }
  return h;
}

/** The headers of every miss: no store, so a withdrawn picture never lingers at the CDN. */
export const MISS_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "Content-Type": "text/plain; charset=utf-8",
};
