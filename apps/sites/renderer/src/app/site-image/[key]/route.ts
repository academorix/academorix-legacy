/**
 * A website picture, same-origin (content contract §2): `/~img/<key>?w=480|960|1600` on the
 * academy's host is rewritten here (next.config.mjs). The API decides (host → academy, the
 * picture is on the live site, the photo rule holds now) and answers a 302 to a signed URL of the
 * EXIF-free width; this route follows it server side and streams the bytes, so the visitor only
 * ever talks to the academy's own host.
 *
 * Nothing the visitor sent is passed on: no cookie (the Worker entry has dropped it already), no
 * authorization, no referrer, no forwarded host; only a password-mode site's access value, which the
 * Worker took from the site's own cookie (src/functions/site-access.function.ts) and the API checks (an unlocked
 * visitor's picture comes back with no audience, so it is never cached for anyone else). The API gets the host, the key, the width, and
 * the visitor's address with the Worker's proof (its rate limit); the bucket gets a bare GET.
 * Cached at the CDN for five minutes only when the API said the picture is public; every miss is
 * the same uncached 404.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { NextRequest } from "next/server";

import {
  AUDIENCE_HEADER,
  IMAGE_MAX_BYTES,
  MISS_HEADERS,
  apiRequestHeaders,
  followableLocation,
  imageApiUrl,
  imageResponseHeaders,
  parseImageRequest,
} from "@/src/functions/site-image.function";
import { capBytes } from "@/src/functions/site-download.function";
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
  const want = parseImageRequest(key, req.nextUrl.searchParams.get("w"));
  // `Host` only: a visitor-sent X-Forwarded-Host must not choose the academy.
  const host = normalizeHost(req.headers.get("host"));
  const origin = apiOrigin();
  if (!want || !host || !origin) return miss();
  let api: Response;
  try {
    api = await fetch(imageApiUrl(origin, host, want.key, want.w), {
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
  if (api.status !== 302 && api.status !== 303 && api.status !== 307) return miss();
  const target = followableLocation(api.headers.get("location"), origin);
  if (!target) return miss();
  let bytes: Response;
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
  if (!bytes.ok || !bytes.body) return miss();
  const headers = imageResponseHeaders(
    api.headers.get(AUDIENCE_HEADER),
    bytes.headers.get("content-type"),
    bytes.headers.get("content-length"),
  );
  if (!headers) return miss();
  // A declared length over the cap is a miss above; a body with no length, or a length that lies,
  // is counted as it streams and errors past the cap (never buffered whole).
  return new Response(capBytes(bytes.body, IMAGE_MAX_BYTES), { status: 200, headers });
}
