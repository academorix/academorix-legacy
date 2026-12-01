// Academorix file contract:
// Purpose: the Doha (GCP me-central1) match video store: resumable upload sessions for one raw/ object, object size, short V4 signed reads, create-only V4 signed writes of derived/ job outputs, bounded reads, server-side copies (a streamed read and an open-size resumable write of one raw/ object), deletes and prefix sweeps over the GCS JSON API, keyless.
// Boundary: no SDK and no key file: tokens and signatures come from the runtime identity (metadata server, IAM signBlob); every fetch is injectable; never logs or keeps a session URI, a token or a signed URL; refuses any bucket outside me-central1.
// Runtime: encore service (files); pure (no Encore import), so its tests run under plain vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { encodeRfc3986, sha256Hex } from "#lib/sigv4";
import type {
  MatchVideoStorage,
  VideoUploadPart,
} from "../../video/services/video-storage.service";

/*
 * ADR 0073 decision 9: children's match video stays in GCP me-central1 (Doha). This module is the
 * store behind `video.storage.provider` = "gcs" (video-storage.ts picks it; the default stays
 * "fake" in every environment). What it does, and what it never does:
 *
 *  - Layout (ADR 0073 phase B, the infra's IAM conditions): two prefixes in the one Doha bucket.
 *    `raw/` holds the original upload and never leaves Doha (the GPU job's account can't read it,
 *    and no URL to it is ever minted for the GPU job). `derived/` holds what the Doha jobs made from
 *    it: the face-blurred copy the GPU job may read, and every job's outputs
 *    (`derived/<tenant uuid>/<job uuid>/<attempt>/<name>`), written only through create-only signed
 *    PUT URLs the API mints per attempt. The file row keeps the academy key
 *    (`<tenant uuid>/video/<file uuid>` or `.../skills/...`); the bucket object is that key under
 *    `raw/`. An object at the bare key (the layout before phase B) is still removed on deletion and
 *    swept on erasure, never read or written.
 *  - Upload: one GCS resumable session per pending file row, for exactly one object name built by
 *    the server from the caller's academy (`raw/<tenant uuid>/video/<file uuid>` or
 *    `.../skills/...`; never client input). The declared size and content type are pinned on the session
 *    (`X-Upload-Content-Length`, `X-Upload-Content-Type`) and `ifGenerationMatch=0` means it can
 *    only create the object, never overwrite one. The session URI is a bearer credential valid for
 *    up to a week: it goes back to the uploader in the response only (the endpoints are
 *    `sensitive`, the idempotency body keeps the file id only), is never logged, never stored and
 *    never put into an error message here.
 *  - Read: one V4 signed GET URL of the whole object, short-lived (the worker's link), signed with
 *    IAM `signBlob` by the runtime service account: no private key anywhere.
 *  - Write (job outputs only): one V4 signed PUT URL per output name, with the content type and
 *    `x-goog-if-generation-match: 0` signed, so it can create its one `derived/` object and never
 *    overwrite one; a key outside `derived/` is refused before anything is signed.
 *  - Copy (a session's recording filed as its match video, ACA-2831): the server streams the source object's bytes
 *    (JSON API `alt=media`, the runtime identity) and writes them to one new `raw/` object through its own resumable
 *    session, create only, whose size is told with the last chunk (the join's size is known only at its end). A copy
 *    over its limit, or with no bytes, cancels the session: nothing is created.
 *  - Delete: object delete and prefix sweeps of `raw/<tenant uuid>/video/`,
 *    `raw/<tenant uuid>/skills/` and `derived/<tenant uuid>/` (and the older bare prefixes; tenant
 *    erasure). Deletion needs the bucket and the runtime identity only, never the privacy
 *    switch, so closing the switch can never trap video that must go.
 *  - Region: the bucket map is validated when the module that holds it loads (any location other
 *    than me-central1 throws), and before the first non-deletion call the bucket's real location is
 *    read from GCS: anything but the region ME-CENTRAL1 refuses.
 *
 * Known limit (written down, not hidden): GCS has no API to list or cancel a session by object
 * name, so a session handed out before a tenant erasure could still finish afterwards and create
 * an object under the erased prefix. The bucket's 30-day lifecycle rule on raw video (ADR 0073,
 * runbook) removes it; the erasure receipt counts what is there at the time of the erasure.
 */

export const VIDEO_GCS_LOCATION = "me-central1";
export const GCS_HOST = "storage.googleapis.com";
const MIB = 1024 * 1024;
/** Chunk size of the sequential upload: a multiple of 256 KiB, as GCS requires (but the last). */
export const GCS_CHUNK_BYTES = 32 * MIB;
/** GCS keeps a resumable session for a week; the client asks for a new one a day before that. */
export const GCS_SESSION_TTL_S = 6 * 24 * 60 * 60;
/** A V4 signed URL works for 7 days at most. */
export const GCS_MAX_SIGNED_URL_TTL_S = 7 * 24 * 60 * 60;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** One environment's video bucket: its name and the location infrastructure created it in. */
export interface GcsVideoBucket {
  bucket: string;
  location: string;
}

const BUCKET_NAME = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;

/**
 * Config validation of the video bucket map (by Encore environment name): every entry must name a
 * valid bucket in me-central1, written exactly so. Throws on the first entry that is not, so a
 * bucket in another region can never be configured; answers the map unchanged otherwise.
 */
export function checkGcsVideoBuckets<T extends Readonly<Record<string, GcsVideoBucket>>>(
  map: T,
): T {
  for (const [env, b] of Object.entries(map)) {
    if (!b || typeof b.bucket !== "string" || !BUCKET_NAME.test(b.bucket))
      throw new Error(`video bucket for "${env}": not a valid bucket name`);
    if (b.location !== VIDEO_GCS_LOCATION)
      throw new Error(
        `video bucket for "${env}": location "${String(b.location)}" refused; match video stays in ${VIDEO_GCS_LOCATION}`,
      );
  }
  return map;
}

/**
 * A GCS call that failed. `reason` is GCS's own short reason (or ours); the message never carries
 * a URL, a session URI, a token or a response body.
 */
export class GcsError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`GCS: ${reason} (HTTP ${status})`);
    this.name = "GcsError";
  }
}

/** The runtime identity: an OAuth access token, the service account's email and IAM signBlob. */
export interface GcsIdentity {
  accessToken(): Promise<string>;
  email(): Promise<string>;
  signBlob(bytes: Uint8Array): Promise<Uint8Array>;
}

const METADATA_SA =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default";

/**
 * The service's own identity from the metadata server (Cloud Run): no key file, no secret. The
 * access token is kept in memory until a minute before it expires; signing goes through IAM
 * Credentials `signBlob` on the service's own account (it needs Token Creator on itself).
 */
export function metadataIdentity(
  fetchImpl: FetchLike = fetch,
  nowMs: () => number = Date.now,
): GcsIdentity {
  let token: { value: string; until: number } | null = null;
  let mail: string | null = null;
  const meta = async (path: string) => {
    const res = await fetchImpl(`${METADATA_SA}/${path}`, {
      headers: { "Metadata-Flavor": "Google" },
    });
    if (!res.ok) throw new GcsError(res.status, `metadata_${path}`);
    return res;
  };
  const accessToken = async () => {
    if (token && nowMs() < token.until) return token.value;
    const j = (await (await meta("token")).json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof j.access_token !== "string" || !j.access_token)
      throw new GcsError(502, "metadata_token_missing");
    const ttl = typeof j.expires_in === "number" && j.expires_in > 0 ? j.expires_in : 300;
    token = { value: j.access_token, until: nowMs() + Math.max(0, ttl - 60) * 1000 };
    return token.value;
  };
  const email = async () => {
    if (mail) return mail;
    const text = (await (await meta("email")).text()).trim();
    if (!/^[^@\s]+@[^@\s]+$/.test(text)) throw new GcsError(502, "metadata_email_missing");
    mail = text;
    return mail;
  };
  return {
    accessToken,
    email,
    async signBlob(bytes) {
      const sa = await email();
      const res = await fetchImpl(
        `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeRfc3986(sa)}:signBlob`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${await accessToken()}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ payload: Buffer.from(bytes).toString("base64") }),
        },
      );
      if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "sign_blob_failed"));
      const j = (await res.json()) as { signedBlob?: unknown };
      if (typeof j.signedBlob !== "string" || !j.signedBlob)
        throw new GcsError(502, "sign_blob_empty");
      return new Uint8Array(Buffer.from(j.signedBlob, "base64"));
    },
  };
}

/** What one call needs: the bucket, the identity, and (tests) a fetch and a clock. */
export interface GcsEnv {
  bucket: string;
  identity: GcsIdentity;
  fetch?: FetchLike;
  now?: () => Date;
}

/** GCS's own short reason from an error body (`error.errors[0].reason`), never the body itself. */
async function reasonOf(res: Response, fallback: string): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { errors?: { reason?: unknown }[] } };
    const r = j.error?.errors?.[0]?.reason;
    return typeof r === "string" && /^[A-Za-z_]{1,64}$/.test(r) ? r : fallback;
  } catch {
    return fallback;
  }
}

async function call(
  env: GcsEnv,
  method: string,
  url: string,
  init: { headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  const token = await env.identity.accessToken();
  return (env.fetch ?? fetch)(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...init.headers },
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
}

const bucketPath = (bucket: string) => `/storage/v1/b/${encodeRfc3986(bucket)}`;
const objectUrl = (env: GcsEnv, key: string) =>
  `https://${GCS_HOST}${bucketPath(env.bucket)}/o/${encodeRfc3986(key)}`;

/** The bucket's location and location type as GCS reports them (e.g. "ME-CENTRAL1", "region"). */
export async function gcsBucketLocation(
  env: GcsEnv,
): Promise<{ location: string; locationType: string }> {
  const res = await call(
    env,
    "GET",
    `https://${GCS_HOST}${bucketPath(env.bucket)}?fields=location,locationType`,
  );
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "bucket_read_failed"));
  const j = (await res.json()) as { location?: unknown; locationType?: unknown };
  return {
    location: typeof j.location === "string" ? j.location : "",
    locationType: typeof j.locationType === "string" ? j.locationType : "",
  };
}

/** True only for a single-region bucket in me-central1 (GCS writes the location in capitals). */
export const isDohaBucket = (l: { location: string; locationType: string }) =>
  l.location.toLowerCase() === VIDEO_GCS_LOCATION && l.locationType.toLowerCase() === "region";

/**
 * A browser origin to bind the session's CORS answers to: an https origin written exactly as its
 * origin (no path, query or credentials), or nothing. The bucket's own CORS list decides whether
 * that origin is answered at all; a native app sends none.
 */
export function uploadOrigin(o: unknown): string | undefined {
  if (typeof o !== "string" || o.length > 255) return undefined;
  try {
    const u = new URL(o);
    return u.protocol === "https:" && u.origin === o ? o : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Start a resumable upload session for exactly one object: size and content type pinned, create
 * only (`ifGenerationMatch=0`). Answers the session URI, checked to be this bucket's own upload
 * URL. The caller hands it to the uploader and keeps nothing.
 */
export async function startResumableSession(
  env: GcsEnv,
  o: { objectKey: string; mime: string; sizeBytes: number; origin?: string },
): Promise<string> {
  const base = `https://${GCS_HOST}/upload${bucketPath(env.bucket)}/o?`;
  const origin = uploadOrigin(o.origin);
  const res = await call(
    env,
    "POST",
    `${base}uploadType=resumable&name=${encodeRfc3986(o.objectKey)}&ifGenerationMatch=0`,
    {
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": o.mime,
        "x-upload-content-length": String(o.sizeBytes),
        ...(origin ? { origin } : {}),
      },
      body: JSON.stringify({ name: o.objectKey, contentType: o.mime }),
    },
  );
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "session_start_failed"));
  const location = res.headers.get("location") ?? "";
  if (!location.startsWith(base) || !/[?&]upload_id=[^&]+/.test(location))
    throw new GcsError(502, "session_location_unexpected");
  return location;
}

/**
 * A resumable session for one object whose size is told with its last chunk (a copy the server streams itself):
 * content type pinned, create only. Answers the session URI, checked to be this bucket's own upload URL; it is used
 * by the server at once and kept nowhere.
 */
export async function startOpenResumableSession(
  env: GcsEnv,
  o: { objectKey: string; mime: string },
): Promise<string> {
  const base = `https://${GCS_HOST}/upload${bucketPath(env.bucket)}/o?`;
  const res = await call(
    env,
    "POST",
    `${base}uploadType=resumable&name=${encodeRfc3986(o.objectKey)}&ifGenerationMatch=0`,
    {
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": o.mime,
      },
      body: JSON.stringify({ name: o.objectKey, contentType: o.mime }),
    },
  );
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "session_start_failed"));
  const location = res.headers.get("location") ?? "";
  if (!location.startsWith(base) || !/[?&]upload_id=[^&]+/.test(location))
    throw new GcsError(502, "session_location_unexpected");
  return location;
}

/** One chunk to a session (the runtime identity's token; the session URI is never logged). */
async function sendChunk(
  env: GcsEnv,
  sessionUrl: string,
  bytes: Uint8Array,
  range: string,
): Promise<Response> {
  const token = await env.identity.accessToken();
  return (env.fetch ?? fetch)(sessionUrl, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-range": range },
    body: bytes,
  });
}

/**
 * Stream bytes into an open session in chunks of GCS_CHUNK_BYTES (a multiple of 256 KiB), the last one with the
 * total. Over `maxBytes`, or with no bytes at all, the session is cancelled and nothing is created
 * (`object_too_large`, `object_empty`). Answers the stored size.
 */
export async function uploadToSession(
  env: GcsEnv,
  sessionUrl: string,
  bytes: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<number> {
  let pending: Uint8Array[] = [];
  let buffered = 0;
  let sent = 0;
  const cancel = async () => {
    const token = await env.identity.accessToken();
    await (env.fetch ?? fetch)(sessionUrl, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  };
  try {
    for await (const chunk of bytes) {
      if (sent + buffered + chunk.length > maxBytes) throw new GcsError(413, "object_too_large");
      pending.push(chunk);
      buffered += chunk.length;
      while (buffered > GCS_CHUNK_BYTES) {
        // More than one chunk held: send one now (never the last: its total is not known yet).
        const all = Buffer.concat(pending);
        const res = await sendChunk(
          env,
          sessionUrl,
          all.subarray(0, GCS_CHUNK_BYTES),
          `bytes ${sent}-${sent + GCS_CHUNK_BYTES - 1}/*`,
        );
        if (res.status !== 308)
          throw new GcsError(res.status, await reasonOf(res, "chunk_refused"));
        sent += GCS_CHUNK_BYTES;
        const rest = all.subarray(GCS_CHUNK_BYTES);
        pending = [rest];
        buffered = rest.length;
      }
    }
    const total = sent + buffered;
    if (total === 0) throw new GcsError(400, "object_empty");
    const last = Buffer.concat(pending);
    const res = await sendChunk(env, sessionUrl, last, `bytes ${sent}-${total - 1}/${total}`);
    if (res.status !== 200 && res.status !== 201)
      throw new GcsError(res.status, await reasonOf(res, "upload_not_finished"));
    return total;
  } catch (e) {
    await cancel();
    throw e;
  }
}

/** An object's bytes as they arrive (JSON API `alt=media`, the runtime identity); refused when there is none. */
export async function* streamGcsObject(env: GcsEnv, key: string): AsyncGenerator<Uint8Array> {
  const res = await call(env, "GET", `${objectUrl(env, key)}?alt=media`);
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "object_read_failed"));
  if (!res.body) return;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    reader.releaseLock();
  }
}

/** The stored object's size, or null when there is none (an upload still in flight has none). */
export async function gcsObjectSize(env: GcsEnv, key: string): Promise<number | null> {
  const res = await call(env, "GET", `${objectUrl(env, key)}?fields=size`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "object_read_failed"));
  const size = Number(((await res.json()) as { size?: unknown }).size);
  return Number.isSafeInteger(size) && size >= 0 ? size : null;
}

/** Delete one object; true when it was there, false when it was already gone. */
export async function deleteGcsObject(env: GcsEnv, key: string): Promise<boolean> {
  const res = await call(env, "DELETE", objectUrl(env, key));
  if (res.status === 404) return false;
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "object_delete_failed"));
  return true;
}

/** Every object name under a prefix, page by page. */
export async function listGcsPrefix(env: GcsEnv, prefix: string): Promise<string[]> {
  const names: string[] = [];
  let page: string | undefined;
  for (let i = 0; i < 10_000; i++) {
    const res = await call(
      env,
      "GET",
      `https://${GCS_HOST}${bucketPath(env.bucket)}/o?prefix=${encodeRfc3986(prefix)}` +
        `&fields=${encodeRfc3986("items(name),nextPageToken")}&maxResults=1000` +
        (page ? `&pageToken=${encodeRfc3986(page)}` : ""),
    );
    if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "list_failed"));
    const j = (await res.json()) as { items?: { name?: unknown }[]; nextPageToken?: unknown };
    for (const it of j.items ?? [])
      if (typeof it.name === "string" && it.name.startsWith(prefix)) names.push(it.name);
    if (typeof j.nextPageToken !== "string" || !j.nextPageToken) return names;
    page = j.nextPageToken;
  }
  throw new GcsError(500, "list_too_long");
}

/** `20261127T120000Z` and `20261127` for a time. */
const stamp = (d: Date) => {
  const datetime = d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return { datetime, date: datetime.slice(0, 8) };
};

/**
 * A V4 signed URL (GOOG4-RSA-SHA256) for one method on one object, signed by the runtime service
 * account through IAM signBlob. `headers` are signed beside `host` (lower-case names): the holder
 * must send exactly those values. No token and no key in the result.
 */
async function signedGcsUrl(
  env: GcsEnv,
  method: "GET" | "PUT",
  key: string,
  ttlSeconds: number,
  headers: Readonly<Record<string, string>> = {},
): Promise<string> {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > GCS_MAX_SIGNED_URL_TTL_S)
    throw new GcsError(400, "signed_url_ttl_out_of_range");
  const email = await env.identity.email();
  const { datetime, date } = stamp((env.now ?? (() => new Date()))());
  const scope = `${date}/auto/storage/goog4_request`;
  const path = `/${encodeRfc3986(env.bucket)}/${key.split("/").map(encodeRfc3986).join("/")}`;
  const signed: Record<string, string> = { host: GCS_HOST };
  for (const [k, v] of Object.entries(headers)) signed[k.toLowerCase()] = v.trim();
  const names = Object.keys(signed).sort();
  const params: Record<string, string> = {
    "X-Goog-Algorithm": "GOOG4-RSA-SHA256",
    "X-Goog-Credential": `${email}/${scope}`,
    "X-Goog-Date": datetime,
    "X-Goog-Expires": String(ttlSeconds),
    "X-Goog-SignedHeaders": names.join(";"),
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(params[k]!)}`)
    .join("&");
  const canonical = [
    method,
    path,
    query,
    ...names.map((n) => `${n}:${signed[n]}`),
    "",
    names.join(";"),
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const toSign = ["GOOG4-RSA-SHA256", datetime, scope, sha256Hex(canonical)].join("\n");
  const sig = Buffer.from(await env.identity.signBlob(new TextEncoder().encode(toSign))).toString(
    "hex",
  );
  return `https://${GCS_HOST}${path}?${query}&X-Goog-Signature=${sig}`;
}

/** A V4 signed GET URL of one object (the only signed header is `host`). */
export async function signedGcsGetUrl(
  env: GcsEnv,
  key: string,
  ttlSeconds: number,
): Promise<string> {
  return signedGcsUrl(env, "GET", key, ttlSeconds);
}

/** The precondition every signed write carries: create the object, never overwrite one. */
export const CREATE_ONLY_HEADER = "x-goog-if-generation-match";

/**
 * A V4 signed PUT URL that can only create one `derived/` object of one content type: the content
 * type and `x-goog-if-generation-match: 0` are signed, so the holder can't change the type, and
 * GCS refuses (412) a write over an object that is already there. Any key outside `derived/`
 * (the stored video's `raw/` prefix above all) is refused before anything is signed. Answers the
 * URL and the headers the writer must send with it.
 */
export async function signedGcsPutUrl(
  env: GcsEnv,
  key: string,
  contentType: string,
  ttlSeconds: number,
): Promise<{ url: string; headers: Record<string, string> }> {
  if (!DERIVED_KEY.test(key)) throw new Error("only a derived/ job output is ever written by URL");
  if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(contentType))
    throw new Error("a signed write needs a plain content type");
  const headers = { "content-type": contentType, [CREATE_ONLY_HEADER]: "0" };
  return { url: await signedGcsUrl(env, "PUT", key, ttlSeconds, headers), headers };
}

/**
 * The bytes of one object, at most `maxBytes` (its size is read first; a larger object is refused
 * as `object_too_large` without reading it). Null when there is no such object.
 */
export async function readGcsObject(
  env: GcsEnv,
  key: string,
  maxBytes: number,
): Promise<Buffer | null> {
  const size = await gcsObjectSize(env, key);
  if (size === null) return null;
  if (size > maxBytes) throw new GcsError(413, "object_too_large");
  const res = await call(env, "GET", `${objectUrl(env, key)}?alt=media`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GcsError(res.status, await reasonOf(res, "object_read_failed"));
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new GcsError(413, "object_too_large");
  return bytes;
}

// --- the store ---------------------------------------------------------------------------------

/** What the store needs before it answers anything (tests inject a fake GCS and identity). */
export interface GcsVideoSource {
  /** `video.privacy.assessmentSigned`. */
  privacySigned: boolean;
  /** This environment's bucket (video-bucket.ts), or null while there is none. */
  bucket: GcsVideoBucket | null;
  /** The runtime identity, or null where there is none (not on GCP). */
  identity: GcsIdentity | null;
  fetch?: FetchLike;
  now?: () => Date;
}

/** The two refusals the store raises, made by the caller (APIErrors in the service). */
export interface GcsVideoRefusals {
  /** The one "not configured" refusal (`files_video_storage_not_configured`). */
  notConfigured: () => Error;
  /** Local staging is a developer machine's job, never the bucket's. */
  localOnly: () => Error;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TENANT_UUID = new RegExp(`^${UUID}$`);
const VIDEO_KEY = new RegExp(`^(${UUID})/(video|skills)/${UUID}$`);
const VIDEO_PREFIXES = ["video", "skills"] as const;
/** The stored originals: never read by the GPU job, never written through a URL. */
export const RAW_PREFIX = "raw/";
/** What the Doha jobs made: the blurred copy and every job's outputs (2-day lifecycle). */
export const DERIVED_PREFIX = "derived/";
/** A job output's name: the result, the blurred copy, or a clip or reel file by its public id. */
export const DERIVED_NAME = /^(result\.json|blurred\.mp4|[a-z]{2,5}_[0-9A-Za-z]{8,40}\.mp4)$/;
/** The most attempts a job's outputs are kept apart for (Cloud Run's retries are far fewer). */
export const MAX_DERIVED_ATTEMPT = 100;
const DERIVED_KEY = new RegExp(
  `^derived/(${UUID})/(${UUID})/([1-9][0-9]?|100)/(result\\.json|blurred\\.mp4|[a-z]{2,5}_[0-9A-Za-z]{8,40}\\.mp4)$`,
);

/**
 * The object key the server built (`<tenant uuid>/(video|skills)/<file uuid>`), and, when the
 * caller's academy is known, inside that academy's own prefix. Anything else is a programming
 * error and never reaches GCS.
 */
export function checkVideoKey(key: string, tenantUuid?: string): void {
  const m = VIDEO_KEY.exec(key);
  if (!m) throw new Error("video object key is not an academy video key");
  if (tenantUuid !== undefined && m[1] !== tenantUuid)
    throw new Error("video object key is outside the caller's academy");
}

/** The bucket object of a stored video: its academy key under `raw/`. */
export function rawObjectKey(key: string, tenantUuid?: string): string {
  checkVideoKey(key, tenantUuid);
  return `${RAW_PREFIX}${key}`;
}

/** Every output of one job, all attempts: `derived/<tenant uuid>/<job uuid>/`. */
export function derivedJobPrefix(tenantUuid: string, jobUuid: string): string {
  if (!TENANT_UUID.test(tenantUuid) || !TENANT_UUID.test(jobUuid))
    throw new Error("a derived prefix needs the academy's and the job's uuids");
  return `${DERIVED_PREFIX}${tenantUuid}/${jobUuid}/`;
}

/** One output of one attempt of one job: `derived/<tenant uuid>/<job uuid>/<attempt>/<name>`. */
export function derivedObjectKey(
  tenantUuid: string,
  jobUuid: string,
  attempt: number,
  name: string,
): string {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_DERIVED_ATTEMPT)
    throw new Error("a derived object needs the job's attempt (1 to 100)");
  if (!DERIVED_NAME.test(name)) throw new Error("not a job output name");
  return `${derivedJobPrefix(tenantUuid, jobUuid)}${attempt}/${name}`;
}

/** True only for a key in `derived/` (a job output or a blurred copy), never `raw/`. */
export const isDerivedKey = (key: string): boolean => DERIVED_KEY.test(key);

/**
 * The Doha bucket's store (`video.storage.provider` = "gcs"). Refuses every call but deletion until
 * the video privacy assessment is signed, the environment has its bucket, the runtime identity is
 * there and GCS confirms the bucket sits in me-central1. Deletion needs the bucket and identity
 * only. One object per video: there are no parts to keep track of.
 */
export class GcsResumableVideoStorage implements MatchVideoStorage {
  readonly name = "gcs" as const;
  /** The bucket whose location GCS has confirmed (asked once per instance and bucket). */
  private confirmed: string | null = null;

  constructor(
    private readonly source: () => Promise<GcsVideoSource>,
    private readonly refusals: GcsVideoRefusals,
    /** The academy's uuid from the caller's tenant id (the service passes `fromPublicId`). */
    private readonly tenantUuidOf: (tenantId: string) => string = (t) => t,
  ) {}

  private async env(forDeletion = false): Promise<GcsEnv> {
    let s: GcsVideoSource;
    try {
      s = await this.source();
    } catch {
      throw this.refusals.notConfigured();
    }
    // A bucket is mapped but this runtime can't act as its service account: deletion must fail
    // and be retried, never read as "nothing to delete".
    if (forDeletion && s.bucket && !s.identity)
      throw new Error(
        "the video bucket's runtime identity is unavailable: deletion will be retried",
      );
    if ((!forDeletion && s.privacySigned !== true) || !s.bucket || !s.identity)
      throw this.refusals.notConfigured();
    const env: GcsEnv = {
      bucket: s.bucket.bucket,
      identity: s.identity,
      ...(s.fetch ? { fetch: s.fetch } : {}),
      ...(s.now ? { now: s.now } : {}),
    };
    if (forDeletion) return env;
    // Config validation already refuses another region; this is GCS's own word on the bucket.
    if (s.bucket.location !== VIDEO_GCS_LOCATION) throw this.refusals.notConfigured();
    if (this.confirmed !== env.bucket) {
      let where: { location: string; locationType: string };
      try {
        where = await gcsBucketLocation(env);
      } catch {
        throw this.refusals.notConfigured();
      }
      if (!isDohaBucket(where)) throw this.refusals.notConfigured();
      this.confirmed = env.bucket;
    }
    return env;
  }

  async assertReady(): Promise<void> {
    await this.env();
  }

  partSizeFor(): number {
    return GCS_CHUNK_BYTES;
  }

  async createUpload(slot: {
    objectKey: string;
    mime: string;
    sizeBytes: number;
    fileId?: string;
    tenantId?: string;
    origin?: string;
  }) {
    const env = await this.env();
    const none: VideoUploadPart[] = [];
    const key = rawObjectKey(
      slot.objectKey,
      slot.tenantId !== undefined ? this.tenantUuidOf(slot.tenantId) : undefined,
    );
    if (!Number.isSafeInteger(slot.sizeBytes) || slot.sizeBytes <= 0)
      throw new Error("a video upload needs a positive whole size");
    const stored = await gcsObjectSize(env, key);
    if (stored !== null) {
      // Already uploaded (a retry after the last chunk): nothing to send, no session.
      if (stored === slot.sizeBytes)
        return {
          uploadId: "gcs-complete",
          partSize: GCS_CHUNK_BYTES,
          parts: none,
          ttlSeconds: GCS_SESSION_TTL_S,
        };
      throw new Error("a different object is already stored under this video key");
    }
    const url = await startResumableSession(env, {
      objectKey: key,
      mime: slot.mime,
      sizeBytes: slot.sizeBytes,
      ...(slot.origin !== undefined ? { origin: slot.origin } : {}),
    });
    return {
      uploadId: "gcs-resumable",
      partSize: GCS_CHUNK_BYTES,
      parts: none,
      ttlSeconds: GCS_SESSION_TTL_S,
      resumable: { url, chunkBytes: GCS_CHUNK_BYTES },
    };
  }

  async completedSize(objectKey: string): Promise<number | null> {
    const env = await this.env();
    return gcsObjectSize(env, rawObjectKey(objectKey));
  }

  async remove(objectKey: string): Promise<void> {
    const env = await this.env(true);
    await deleteGcsObject(env, rawObjectKey(objectKey));
    // The layout before phase B kept the object at the bare key: deletion still reaches it.
    await deleteGcsObject(env, objectKey);
  }

  async stageLocal(): Promise<string> {
    await this.env();
    throw this.refusals.localOnly();
  }

  /**
   * The Doha CPU job's read links of the ORIGINAL (`raw/`). Never handed to the GPU job: it gets
   * `derivedReadUrl` of the blurred copy only (video-job-files.ts).
   */
  async readUrls(objectKey: string, sizeBytes: number, _partSize: number, ttlSeconds: number) {
    const env = await this.env();
    const url = await signedGcsGetUrl(env, rawObjectKey(objectKey), ttlSeconds);
    return [{ partNumber: 1, url, sizeBytes }];
  }

  /**
   * Create-only signed PUT URLs for one attempt's outputs, under
   * `derived/<tenant uuid>/<job uuid>/<attempt>/` (each name checked; the caller checked it against
   * the job's stored spec first). Gated like a read: the store must be open.
   */
  async jobOutputPutUrls(
    tenantUuid: string,
    jobUuid: string,
    attempt: number,
    outputs: readonly { name: string; contentType: string }[],
    ttlSeconds: number,
  ): Promise<{ name: string; url: string; headers: Record<string, string> }[]> {
    const env = await this.env();
    const urls = [];
    for (const o of outputs) {
      const key = derivedObjectKey(tenantUuid, jobUuid, attempt, o.name);
      urls.push({ name: o.name, ...(await signedGcsPutUrl(env, key, o.contentType, ttlSeconds)) });
    }
    return urls;
  }

  /** One attempt's output, at most `maxBytes`; null when the job wrote no such file. */
  async readJobOutput(
    tenantUuid: string,
    jobUuid: string,
    attempt: number,
    name: string,
    maxBytes: number,
  ): Promise<Buffer | null> {
    const env = await this.env();
    return readGcsObject(env, derivedObjectKey(tenantUuid, jobUuid, attempt, name), maxBytes);
  }

  /**
   * One signed GET of a `derived/` object (the blurred copy, for the GPU job), only when it is
   * there: null otherwise. Never a `raw/` key: the key is built here from ids, never taken.
   */
  async derivedReadUrl(
    tenantUuid: string,
    jobUuid: string,
    attempt: number,
    name: string,
    ttlSeconds: number,
  ): Promise<VideoUploadPart | null> {
    const env = await this.env();
    const key = derivedObjectKey(tenantUuid, jobUuid, attempt, name);
    if (!isDerivedKey(key)) throw new Error("only a derived/ object is read by the GPU job");
    const size = await gcsObjectSize(env, key);
    if (size === null) return null;
    return { partNumber: 1, url: await signedGcsGetUrl(env, key, ttlSeconds), sizeBytes: size };
  }

  /**
   * Remove one job's outputs, every attempt (`derived/<tenant uuid>/<job uuid>/`), but the names
   * in `keep` (a live blurred copy). Deletion: needs the bucket and identity only. The count.
   */
  async removeJobOutputs(
    tenantUuid: string,
    jobUuid: string,
    keep: readonly string[] = [],
  ): Promise<number> {
    const env = await this.env(true);
    let removed = 0;
    for (const name of await listGcsPrefix(env, derivedJobPrefix(tenantUuid, jobUuid))) {
      if (keep.includes(name.slice(name.lastIndexOf("/") + 1))) continue;
      if (await deleteGcsObject(env, name)) removed++;
    }
    return removed;
  }

  /**
   * Every prefix one academy has here: its originals and the bare layout before phase B (video
   * and skills each), and everything the Doha jobs made from them.
   */
  private tenantPrefixes(tenantUuid: string): string[] {
    // Never an empty or partial prefix: it would sweep other academies' video.
    if (!TENANT_UUID.test(tenantUuid)) throw new Error("a tenant sweep needs a tenant uuid");
    return [
      ...VIDEO_PREFIXES.map((p) => `${RAW_PREFIX}${tenantUuid}/${p}/`),
      ...VIDEO_PREFIXES.map((p) => `${tenantUuid}/${p}/`),
      `${DERIVED_PREFIX}${tenantUuid}/`,
    ];
  }

  async removeTenantObjects(tenantUuid: string): Promise<number> {
    const env = await this.env(true);
    let removed = 0;
    for (const prefix of this.tenantPrefixes(tenantUuid))
      for (const name of await listGcsPrefix(env, prefix))
        if (await deleteGcsObject(env, name)) removed++;
    return removed;
  }

  async countTenantObjects(tenantUuid: string): Promise<number> {
    const env = await this.env(true);
    let left = 0;
    for (const prefix of this.tenantPrefixes(tenantUuid))
      left += (await listGcsPrefix(env, prefix)).length;
    return left;
  }

  /** A stored original's bytes, for a copy the server makes itself (gated like a read). */
  async readObject(objectKey: string): Promise<AsyncIterable<Uint8Array>> {
    const env = await this.env();
    return streamGcsObject(env, rawObjectKey(objectKey));
  }

  /**
   * A new original from bytes the server streams (a copy): one open-size resumable session for the academy's own
   * `raw/` key, create only. Refused when something is already stored under the key.
   */
  async writeObject(
    slot: { objectKey: string; mime: string; tenantId: string },
    bytes: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<{ sizeBytes: number }> {
    const env = await this.env();
    const key = rawObjectKey(slot.objectKey, this.tenantUuidOf(slot.tenantId));
    if ((await gcsObjectSize(env, key)) !== null)
      throw new Error("a video is already stored under this key");
    const session = await startOpenResumableSession(env, { objectKey: key, mime: slot.mime });
    return { sizeBytes: await uploadToSession(env, session, bytes, maxBytes) };
  }
}
