// Academorix file contract:
// Purpose: the brand-assets edge reader (ACA-3137 part B, CTO ruling 2 Dec): a Cloudflare Worker that serves the objects of the PRIVATE production-selfhost brand-assets bucket read-only and cached at the edge, signing each S3 GET with the bucket's read-only IAM user (SigV4).
// Boundary: GET and HEAD only; one bucket (env BUCKET), never a listing, never a write; S3 errors answer a bare 404 / 502 with no S3 detail; the access key lives only in the Worker's secrets (set by a person by name), never in this repository. NOT deployed by this branch.
// Runtime: Cloudflare Workers
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §8

/** Bindings (wrangler.jsonc `vars` + secrets). */
export interface Env {
  /** The private bucket's physical name (`academorix-shp-brand-assets-<account>`). */
  BUCKET: string;
  /**
   * The bucket's region, the stack's `-c region=`: me-central-1 (GCC only, {@link GCC_REGIONS}), or
   * the interim EU region (eu-south-1) only while INTERIM_EU is "true". Every region of the
   * unsigned-region gate (infra/selfhost/unsigned-regions.txt: eu-west-3, me-south-1; ACA-3982 waves
   * r6, r7) is refused with or without it.
   */
  REGION: string;
  /**
   * "true" admits the interim EU region eu-south-1 (owner FIG-88, 3 Dec; outside the GCC,
   * RUNBOOK-PROD.md §1a). Absent or anything else: GCC regions only.
   */
  INTERIM_EU?: string;
  /** Edge cache lifetime in seconds for a found object. */
  CACHE_SECONDS: string;
  /** Secret: access key id of `academorix-shp-brand-assets-reader` (s3:GetObject on this bucket only). */
  S3_ACCESS_KEY_ID: string;
  /** Secret: its secret access key. */
  S3_SECRET_ACCESS_KEY: string;
}

/** The parts of the Workers runtime this file uses (kept local: infra/selfhost has no workers-types). */
interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}
declare const caches: {
  default: {
    match(request: Request): Promise<Response | undefined>;
    put(request: Request, response: Response): Promise<void>;
  };
};

/**
 * The only regions the bucket may be in (residency rule: GCC only; src/config.ts GCC_REGIONS, kept
 * here because the Worker bundles nothing from the CDK app). Any other REGION answers a bare 502
 * and no S3 request is made. me-south-1 is not one (ACA-3982 wave r7, the unsigned-region gate; a
 * test keeps this list free of every gate entry).
 */
export const GCC_REGIONS: readonly string[] = ["me-central-1"];

/**
 * The interim EU region (src/config.ts INTERIM_REGIONS): admitted only with INTERIM_EU "true".
 * eu-west-3 is not one (ACA-3982 wave r6, the unsigned-region gate): it answers a bare 502.
 */
export const INTERIM_REGIONS: readonly string[] = ["eu-south-1"];

/** True when the Worker may sign for `env.REGION`. */
export const regionAllowed = (env: Pick<Env, "REGION" | "INTERIM_EU">): boolean =>
  GCC_REGIONS.includes(env.REGION) ||
  (env.INTERIM_EU === "true" && INTERIM_REGIONS.includes(env.REGION));

/** Response headers copied from S3; everything else (all `x-amz-*`) is dropped. */
const KEPT_HEADERS = ["content-type", "content-length", "etag", "last-modified"] as const;

/**
 * The object key for a request path, or null when the path cannot name a brand asset: empty,
 * a directory, `.` / `..` segments, a doubled slash, control characters or over 1 024 bytes.
 * @param pathname - `URL.pathname` (percent-encoded).
 */
export function objectKey(pathname: string): string | null {
  let key: string;
  try {
    key = decodeURIComponent(pathname.replace(/^\/+/, ""));
  } catch {
    return null;
  }
  if (key === "" || key.endsWith("/") || key.includes("//")) return null;
  if (key.split("/").some((s) => s === "." || s === "..")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(key)) return null;
  if (new TextEncoder().encode(key).length > 1024) return null;
  return key;
}

/** RFC 3986 encoding of one key segment, as SigV4 canonical URIs for S3 require. */
const encodeSegment = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data));
}

/**
 * Builds a SigV4-signed S3 request (virtual-hosted style, unsigned payload).
 * @param method - GET or HEAD.
 * @param key - the object key (unencoded).
 * @param env - bucket, region and credentials.
 * @param now - signing time (injected for tests).
 */
export async function signedS3Request(
  method: "GET" | "HEAD",
  key: string,
  env: Pick<Env, "BUCKET" | "REGION" | "S3_ACCESS_KEY_ID" | "S3_SECRET_ACCESS_KEY">,
  now: Date = new Date(),
): Promise<Request> {
  const host = `${env.BUCKET}.s3.${env.REGION}.amazonaws.com`;
  const path = `/${key.split("/").map(encodeSegment).join("/")}`;
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const payload = "UNSIGNED-PAYLOAD";
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonical = [
    method,
    path,
    "",
    `host:${host}`,
    `x-amz-content-sha256:${payload}`,
    `x-amz-date:${amzDate}`,
    "",
    signedHeaders,
    payload,
  ].join("\n");
  const scope = `${day}/${env.REGION}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonical)].join("\n");
  let k = await hmac(new TextEncoder().encode(`AWS4${env.S3_SECRET_ACCESS_KEY}`), day);
  for (const part of [env.REGION, "s3", "aws4_request"]) k = await hmac(k, part);
  const signature = hex(await hmac(k, toSign));
  return new Request(`https://${host}${path}`, {
    method,
    headers: {
      "x-amz-content-sha256": payload,
      "x-amz-date": amzDate,
      authorization: `AWS4-HMAC-SHA256 Credential=${env.S3_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  });
}

const bare = (status: number, extra: Record<string, string> = {}) =>
  new Response(null, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD")
      return bare(405, { allow: "GET, HEAD" });
    const url = new URL(request.url);
    const key = objectKey(url.pathname);
    if (!key) return bare(404);
    if (!regionAllowed(env)) return bare(502);

    // One cache entry per object: the query string never reaches S3 and never splits the cache.
    const cacheKey = new Request(`${url.origin}${url.pathname}`, { method: "GET" });
    const hit = await caches.default.match(cacheKey);
    if (hit) return request.method === "HEAD" ? new Response(null, { headers: hit.headers }) : hit;

    const upstream = await fetch(await signedS3Request("GET", key, env));
    // S3 answers 403 for a missing key when the reader may not list: both are a plain 404 here.
    if (upstream.status === 403 || upstream.status === 404) return bare(404);
    if (!upstream.ok) return bare(502);

    const headers = new Headers();
    for (const h of KEPT_HEADERS) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    const seconds = Number(env.CACHE_SECONDS) > 0 ? Number(env.CACHE_SECONDS) : 86_400;
    headers.set("cache-control", `public, max-age=${seconds}`);
    headers.set("x-content-type-options", "nosniff");
    headers.set(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    const response = new Response(upstream.body, { status: 200, headers });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return request.method === "HEAD" ? new Response(null, { headers }) : response;
  },
};
