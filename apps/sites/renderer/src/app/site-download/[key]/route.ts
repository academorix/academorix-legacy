/**
 * A download section's PDF, same-origin (wave 3f): `/~dl/<key>` on the academy's host is
 * rewritten here (next.config.mjs). The API decides (host → academy, the file is on the live site,
 * a clean PDF) and answers a 302 to a signed URL (or the bytes themselves); this route follows it
 * server side and streams the file as an attachment, so the visitor only ever talks to the
 * academy's own host (src/functions/site-download.function.ts).
 *
 * The size is capped twice: by the declared length before any byte is read, and by counting while
 * the body streams (a chunked answer has no length); nothing is buffered whole.
 *
 * Nothing the visitor sent is passed on: no cookie (the Worker entry has dropped it already), no
 * authorization, no referrer, no forwarded host; only a password-mode site's access value, which the
 * Worker took from the site's own cookie (src/functions/site-access.function.ts) and the API checks. Every miss is the same uncached 404.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { NextRequest } from "next/server";

import {
  DOWNLOAD_AUDIENCE_HEADER,
  DOWNLOAD_NAME_HEADER,
  capBytes,
  downloadApiUrl,
  downloadMaxBytes,
  downloadResponseHeaders,
  isSiteDownloadKey,
} from "@/src/functions/site-download.function";
import {
  MISS_HEADERS,
  apiRequestHeaders,
  followableLocation,
} from "@/src/functions/site-image.function";
import { SITE_ACCESS_HEADER, siteAccessHeaders } from "@/src/functions/site-access.function";
import { normalizeHost } from "@/src/functions/site-url.function";

export const dynamic = "force-dynamic";

const miss = () => new Response("Not found.", { status: 404, headers: MISS_HEADERS });

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  // `Host` only: a visitor-sent X-Forwarded-Host must not choose the academy.
  const host = normalizeHost(req.headers.get("host"));
  const origin = apiOrigin();
  if (!isSiteDownloadKey(key) || !host || !origin) return miss();
  let api: Response;
  try {
    api = await fetch(downloadApiUrl(origin, host, key), {
      headers: {
        ...apiRequestHeaders(
          req.headers.get("cf-connecting-ip"),
          process.env.EDGE_WORKER_SHARED_SECRET,
        ),
        // A password-mode site's visitor: their access value, checked by the API like a page's.
        ...siteAccessHeaders(req.headers.get(SITE_ACCESS_HEADER)),
      },
      // Never follow with the proof header attached: the redirect is followed below, bare.
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return new Response("Unavailable.", { status: 502, headers: MISS_HEADERS });
  }
  if (api.status === 429)
    return new Response("Too many requests.", {
      status: 429,
      headers: { ...MISS_HEADERS, "Retry-After": api.headers.get("retry-after") ?? "60" },
    });
  const audience = api.headers.get(DOWNLOAD_AUDIENCE_HEADER);
  // The file's name, URI-encoded by the API (marketing site-downloads.ts).
  let name: string | null = null;
  try {
    name = decodeURIComponent(api.headers.get(DOWNLOAD_NAME_HEADER) ?? "");
  } catch {
    name = null;
  }
  let bytes: Response = api;
  if (api.status === 302 || api.status === 303 || api.status === 307) {
    const target = followableLocation(api.headers.get("location"), origin);
    if (!target) return miss();
    try {
      bytes = await fetch(target, {
        // "manual", not "error": workerd refuses "error". A redirect from the bucket is not followed
        // (it answers 3xx, which is not `ok`, so the route misses).
        redirect: "manual",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } catch {
      return miss();
    }
  } else if (api.status !== 200) return miss();
  if (!bytes.ok || !bytes.body) return miss();
  const max = downloadMaxBytes(process.env.SITES_DOWNLOAD_MAX_BYTES);
  const headers = downloadResponseHeaders(
    audience,
    bytes.headers.get("content-type"),
    bytes.headers.get("content-length"),
    name,
    max,
  );
  // A file over the cap by its declared length answers like any miss. One that grows past it while
  // streaming (no length, or a length that lies) is cut off: the stream errors, nothing is buffered.
  if (!headers) return miss();
  return new Response(capBytes(bytes.body, max), { status: 200, headers });
}
