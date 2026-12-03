// Academorix file contract:
// Purpose: the S3 REST calls and presigning the real video bucket needs: multipart create, list, complete, abort, head, delete, count by prefix, presigned part and read URLs.
// Boundary: no SDK; every fetch is injectable; takes its target (bucket, region, keys) from the caller and holds no secret itself.
// Runtime: encore service (files)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { amzDate, canonicalQuery, encodeRfc3986, presignV4, sha256Hex, signV4 } from "#lib/sigv4";
import { s3Host, type S3Target } from "./s3.function";

/*
 * The S3 calls the match video bucket needs (video-storage.ts `S3MultipartVideoStorage`, ADR 0041;
 * apps/academorix/docs/src/internal/runbooks/video-storage.md): multipart upload (create, list in-flight uploads, list parts,
 * complete, abort), head, delete, delete and count by prefix (tenant erasure), and presigning
 * for the browser's UploadPart links and the GPU worker's one GET link. AWS Signature V4 over
 * `fetch` (platform/service-kit/sigv4.ts); no SDK, no dependency. Every request goes through the injectable `fetch`
 * of `S3Env`, so tests run these against an in-memory S3 (fake-s3.ts) and never reach AWS.
 *
 * Nothing here is wired to a bucket by itself: `S3MultipartVideoStorage` builds the `S3Env` only
 * when the video privacy assessment is signed, the environment has its bucket and credentials
 * (video-bucket.ts: the key pair, or keyless runtime credentials whose session token is sent as
 * `x-amz-security-token`, `X-Amz-Security-Token` in a presigned link, and never logged). Errors
 * carry the S3 status and error code only, never a body.
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface S3Env {
  target: S3Target;
  /** Defaults to the global `fetch`; tests inject a fake S3. */
  fetch?: FetchLike;
  /** Defaults to the clock; tests fix it. */
  now?: () => Date;
}

/** An S3 refusal: the status and error code (e.g. `NoSuchUpload`), never a response body. */
export class S3Error extends Error {
  constructor(
    readonly what: string,
    readonly status: number,
    readonly s3Code: string,
  ) {
    super(`s3 ${what} ${status} ${s3Code}`.trim());
    this.name = "S3Error";
  }
}

const REQUEST_TIMEOUT_MS = 60_000;
const nowOf = (env: S3Env) => (env.now ? env.now() : new Date());

/** The canonical path of an object key (each segment RFC 3986 encoded, `/` kept); `""` = the bucket. */
const keyPath = (key: string) =>
  key === "" ? "/" : `/${key.split("/").map(encodeRfc3986).join("/")}`;

const xmlText = (xml: string, tag: string) =>
  new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1];
const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

async function call(
  env: S3Env,
  method: "GET" | "PUT" | "POST" | "DELETE" | "HEAD",
  key: string,
  opts: { query?: Record<string, string>; body?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const host = s3Host(env.target);
  const path = keyPath(key);
  const query = canonicalQuery(opts.query ?? {});
  const payloadHash = sha256Hex(opts.body ?? "");
  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate(nowOf(env)),
    ...opts.headers,
  };
  if (opts.body !== undefined) headers["content-type"] = "application/xml";
  if (env.target.sessionToken) headers["x-amz-security-token"] = env.target.sessionToken;
  const authorization = signV4({
    method,
    path,
    query,
    headers,
    payloadHash,
    region: env.target.region,
    accessKeyId: env.target.accessKeyId,
    secretAccessKey: env.target.secretAccessKey,
  });
  const { host: _host, ...sent } = headers;
  const init: RequestInit = {
    method,
    headers: { ...sent, authorization },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (opts.body !== undefined) init.body = opts.body;
  return (env.fetch ?? fetch)(`https://${host}${path}${query ? `?${query}` : ""}`, init);
}

async function fail(what: string, r: Response): Promise<S3Error> {
  const code = /<Code>([^<]+)<\/Code>/.exec(await r.text().catch(() => ""))?.[1] ?? "";
  return new S3Error(what, r.status, code);
}

/** A multipart upload that is started and not yet completed or aborted. */
export interface InFlightUpload {
  key: string;
  uploadId: string;
  initiated: string;
}

/** Start a multipart upload (server-side encryption SSE-S3); returns its upload id. */
export async function createMultipartUpload(
  env: S3Env,
  key: string,
  contentType: string,
): Promise<string> {
  const r = await call(env, "POST", key, {
    query: { uploads: "" },
    headers: { "x-amz-server-side-encryption": "AES256", "content-type": contentType },
  });
  if (!r.ok) throw await fail("create-multipart", r);
  const uploadId = xmlText(await r.text(), "UploadId");
  if (!uploadId) throw new S3Error("create-multipart", r.status, "NoUploadId");
  return unescapeXml(uploadId);
}

/** The in-flight multipart uploads whose key starts with `prefix` (all pages). */
export async function listMultipartUploads(env: S3Env, prefix: string): Promise<InFlightUpload[]> {
  const out: InFlightUpload[] = [];
  let keyMarker = "";
  let uploadIdMarker = "";
  for (;;) {
    const r = await call(env, "GET", "", {
      query: {
        uploads: "",
        prefix,
        "max-uploads": "1000",
        ...(keyMarker ? { "key-marker": keyMarker } : {}),
        ...(uploadIdMarker ? { "upload-id-marker": uploadIdMarker } : {}),
      },
    });
    if (!r.ok) throw await fail("list-multipart-uploads", r);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Upload>([\s\S]*?)<\/Upload>/g)) {
      const k = xmlText(m[1]!, "Key");
      const id = xmlText(m[1]!, "UploadId");
      if (k !== undefined && id)
        out.push({
          key: unescapeXml(k),
          uploadId: unescapeXml(id),
          initiated: xmlText(m[1]!, "Initiated") ?? "",
        });
    }
    if (xmlText(xml, "IsTruncated") !== "true") return out;
    keyMarker = unescapeXml(xmlText(xml, "NextKeyMarker") ?? "");
    uploadIdMarker = unescapeXml(xmlText(xml, "NextUploadIdMarker") ?? "");
    if (!keyMarker && !uploadIdMarker) return out;
  }
}

/** One uploaded part: `etag` is kept exactly as S3 wrote it in XML (quotes escaped), for Complete. */
export interface UploadedPart {
  partNumber: number;
  size: number;
  etag: string;
}

/** Every uploaded part of one multipart upload (all pages), ascending. */
export async function listParts(
  env: S3Env,
  key: string,
  uploadId: string,
): Promise<UploadedPart[]> {
  const out: UploadedPart[] = [];
  let marker = "";
  for (;;) {
    const r = await call(env, "GET", key, {
      query: {
        uploadId,
        "max-parts": "1000",
        ...(marker ? { "part-number-marker": marker } : {}),
      },
    });
    if (!r.ok) throw await fail("list-parts", r);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)) {
      const n = Number(xmlText(m[1]!, "PartNumber"));
      const size = Number(xmlText(m[1]!, "Size"));
      const etag = xmlText(m[1]!, "ETag") ?? "";
      if (Number.isInteger(n) && Number.isFinite(size)) out.push({ partNumber: n, size, etag });
    }
    if (xmlText(xml, "IsTruncated") !== "true") break;
    marker = xmlText(xml, "NextPartNumberMarker") ?? "";
    if (!marker) break;
  }
  return out.sort((a, b) => a.partNumber - b.partNumber);
}

/**
 * Join the parts into the object. The ETags are sent from here (read with `listParts`), so the
 * browser never needs the ETag response header and the bucket's CORS needs no ExposeHeaders.
 * S3 can answer 200 with an error document: that is an error here too.
 */
export async function completeMultipartUpload(
  env: S3Env,
  key: string,
  uploadId: string,
  parts: readonly { partNumber: number; etag: string }[],
): Promise<void> {
  const body =
    "<CompleteMultipartUpload>" +
    parts
      .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag}</ETag></Part>`)
      .join("") +
    "</CompleteMultipartUpload>";
  const r = await call(env, "POST", key, { query: { uploadId }, body });
  if (!r.ok) throw await fail("complete-multipart", r);
  const xml = await r.text();
  if (/<Error>/.test(xml))
    throw new S3Error("complete-multipart", r.status, xmlText(xml, "Code") ?? "");
}

/** Abort one multipart upload (its parts go); an upload already gone is fine. */
export async function abortMultipartUpload(env: S3Env, key: string, uploadId: string) {
  const r = await call(env, "DELETE", key, { query: { uploadId } });
  if (!r.ok && r.status !== 404) throw await fail("abort-multipart", r);
}

/** The object's stored size, or null when it doesn't exist. */
export async function headObject(env: S3Env, key: string): Promise<{ size: number } | null> {
  const r = await call(env, "HEAD", key);
  if (r.status === 404) return null;
  if (!r.ok) throw await fail("head", r);
  const size = Number(r.headers.get("content-length"));
  if (!Number.isFinite(size)) throw new S3Error("head", r.status, "NoContentLength");
  return { size };
}

/** Delete one object (already gone is fine). */
export async function deleteObject(env: S3Env, key: string) {
  const r = await call(env, "DELETE", key);
  if (!r.ok && r.status !== 404) throw await fail("delete", r);
}

/**
 * Remove everything under a key prefix: every in-flight multipart upload is aborted, then every
 * object listed is deleted (a listing of our own keyed prefix; idempotent). Returns how many
 * objects and uploads went. The prefix must end in `/` so one academy's prefix is never another's.
 */
export async function deletePrefix(env: S3Env, prefix: string): Promise<number> {
  if (!prefix.endsWith("/") || prefix === "/")
    throw new Error("deletePrefix needs a prefix ending in /");
  let removed = 0;
  for (const u of await listMultipartUploads(env, prefix)) {
    await abortMultipartUpload(env, u.key, u.uploadId);
    removed++;
  }
  let token = "";
  for (;;) {
    const r = await call(env, "GET", "", {
      query: {
        "list-type": "2",
        prefix,
        "max-keys": "1000",
        ...(token ? { "continuation-token": token } : {}),
      },
    });
    if (!r.ok) throw await fail("list-objects", r);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const k = xmlText(m[1]!, "Key");
      if (k === undefined) continue;
      await deleteObject(env, unescapeXml(k));
      removed++;
    }
    token =
      xmlText(xml, "IsTruncated") === "true"
        ? unescapeXml(xmlText(xml, "NextContinuationToken") ?? "")
        : "";
    if (!token) return removed;
  }
}

/**
 * How many objects and in-flight multipart uploads are under `prefix` (every page), exactly what
 * `deletePrefix` removes: tenant erasure's proof that nothing is left. A count only, never a key.
 */
export async function countPrefix(env: S3Env, prefix: string): Promise<number> {
  if (!prefix.endsWith("/") || prefix === "/")
    throw new Error("countPrefix needs a prefix ending in /");
  let left = (await listMultipartUploads(env, prefix)).length;
  let token = "";
  for (;;) {
    const r = await call(env, "GET", "", {
      query: {
        "list-type": "2",
        prefix,
        "max-keys": "1000",
        ...(token ? { "continuation-token": token } : {}),
      },
    });
    if (!r.ok) throw await fail("list-objects", r);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g))
      if (xmlText(m[1]!, "Key") !== undefined) left++;
    token =
      xmlText(xml, "IsTruncated") === "true"
        ? unescapeXml(xmlText(xml, "NextContinuationToken") ?? "")
        : "";
    if (!token) return left;
  }
}

function presign(
  env: S3Env,
  method: "GET" | "PUT",
  key: string,
  ttlSeconds: number,
  query: Record<string, string> = {},
  contentLength?: number,
): string {
  const host = s3Host(env.target);
  const path = keyPath(key);
  const q = presignV4({
    method,
    host,
    path,
    query,
    amz: amzDate(nowOf(env)),
    expiresSeconds: ttlSeconds,
    region: env.target.region,
    accessKeyId: env.target.accessKeyId,
    secretAccessKey: env.target.secretAccessKey,
    ...(env.target.sessionToken ? { sessionToken: env.target.sessionToken } : {}),
    ...(contentLength === undefined ? {} : { contentLength }),
  });
  return `https://${host}${path}?${q}`;
}

/** A presigned PUT for one part of a multipart upload (the browser sends the part's bytes to it). */
export const presignUploadPart = (
  env: S3Env,
  key: string,
  uploadId: string,
  partNumber: number,
  ttlSeconds: number,
  sizeBytes: number,
) => presign(env, "PUT", key, ttlSeconds, { partNumber: String(partNumber), uploadId }, sizeBytes);

/** A presigned GET of the whole object (the GPU worker's read). */
export const presignGetObject = (env: S3Env, key: string, ttlSeconds: number) =>
  presign(env, "GET", key, ttlSeconds);
