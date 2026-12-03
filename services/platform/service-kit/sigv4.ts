import { createHash, createHmac } from "node:crypto";

/*
 * AWS Signature V4 over `fetch`, no SDK (ADR 0004, ADR 0024): the S3 scan client
 * (platform/files/src/modules/files/functions/s3.function.ts) and the Textract adapter (platform/ocr/src/modules/ocr/drivers/textract.driver.ts) sign with this.
 */

const hmac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();

export const sha256Hex = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

/** `20130524T000000Z` for a date. */
export const amzDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/**
 * SigV4 `Authorization` for one request (pure; exported for the AWS test vector). `headers` are
 * lower-case names and must include `host` and `x-amz-date`.
 */
export function signV4(opts: {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  payloadHash: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** The AWS signing name; S3 by default. */
  service?: string;
}): string {
  const service = opts.service ?? "s3";
  const amz = opts.headers["x-amz-date"]!;
  const day = amz.slice(0, 8);
  const names = Object.keys(opts.headers).sort();
  const canonical = [
    opts.method,
    opts.path,
    opts.query,
    names.map((n) => `${n}:${opts.headers[n]!.trim()}\n`).join(""),
    names.join(";"),
    opts.payloadHash,
  ].join("\n");
  const scope = `${day}/${opts.region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonical)].join("\n");
  const signature = createHmac(
    "sha256",
    signingKey(opts.secretAccessKey, day, opts.region, service),
  )
    .update(toSign)
    .digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${scope},SignedHeaders=${names.join(";")},Signature=${signature}`;
}

/** The SigV4 signing key for one day, region and service. */
function signingKey(secretAccessKey: string, day: string, region: string, service: string): Buffer {
  let key: Buffer = hmac(`AWS4${secretAccessKey}`, day);
  for (const part of [region, service, "aws4_request"]) key = hmac(key, part);
  return key;
}

/** RFC 3986 percent-encoding as SigV4 wants it (`!'()*` encoded too; `/` encoded). */
export const encodeRfc3986 = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * The canonical query string: every name and value percent-encoded, sorted by encoded name (then
 * value). Pass the result as `query` to `signV4`, and use it as the URL's query.
 */
export function canonicalQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/**
 * A presigned URL's query string (SigV4 query-string signing; pure, exported for the AWS example
 * vector). `path` is the already-encoded canonical path; `host` is the only signed header and
 * the payload is `UNSIGNED-PAYLOAD` (what S3 expects for a presigned request). The result is the
 * full query (the caller's `query` parameters, the `X-Amz-*` ones and `X-Amz-Signature`): put it
 * after `https://<host><path>?`. The secret key is used here and appears nowhere in the result.
 * `amz` is the request time as `20130524T000000Z`; the link works for `expiresSeconds` from it
 * (S3 allows at most 7 days).
 */
export function presignV4(opts: {
  method: string;
  host: string;
  path: string;
  query?: Record<string, string>;
  amz: string;
  expiresSeconds: number;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  service?: string;
  /**
   * Sign the request's `Content-Length` too: the link then works only for a body of exactly that
   * many bytes (a browser sends the header itself). Without it only the host is signed.
   */
  contentLength?: number;
  /**
   * The session token of temporary credentials (a runtime role): it goes into the signed query as
   * `X-Amz-Security-Token`. Never logged.
   */
  sessionToken?: string;
}): string {
  const service = opts.service ?? "s3";
  const signedHeaders = opts.contentLength === undefined ? "host" : "content-length;host";
  const headerLines =
    opts.contentLength === undefined
      ? `host:${opts.host}\n`
      : `content-length:${opts.contentLength}\nhost:${opts.host}\n`;
  if (
    !Number.isInteger(opts.expiresSeconds) ||
    opts.expiresSeconds < 1 ||
    opts.expiresSeconds > 604800
  )
    throw new Error("presign: expiresSeconds must be a whole number from 1 to 604800");
  const day = opts.amz.slice(0, 8);
  const scope = `${day}/${opts.region}/${service}/aws4_request`;
  const query = canonicalQuery({
    ...opts.query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${opts.accessKeyId}/${scope}`,
    "X-Amz-Date": opts.amz,
    "X-Amz-Expires": String(opts.expiresSeconds),
    ...(opts.sessionToken ? { "X-Amz-Security-Token": opts.sessionToken } : {}),
    "X-Amz-SignedHeaders": signedHeaders,
  });
  const canonical = [
    opts.method,
    opts.path,
    query,
    headerLines,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", opts.amz, scope, sha256Hex(canonical)].join("\n");
  const signature = createHmac(
    "sha256",
    signingKey(opts.secretAccessKey, day, opts.region, service),
  )
    .update(toSign)
    .digest("hex");
  return `${query}&X-Amz-Signature=${signature}`;
}
