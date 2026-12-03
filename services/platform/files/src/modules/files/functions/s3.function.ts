import { amzDate, sha256Hex as sha256, signV4 } from "#lib/sigv4";

export { signV4 };

/*
 * The smallest S3 REST client the virus scan needs (ADR 0004): PUT an object, read its tags,
 * DELETE it — on the scan-staging bucket only, never on `care-files` (that stays Encore object
 * storage). AWS Signature V4 over `fetch`; no SDK, no dependency.
 */

export interface S3Target {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** The session token of temporary (keyless, runtime role) credentials; none for a key pair. */
  sessionToken?: string;
}

// RFC 3986 encoding S3 expects in the canonical URI (each segment; "/" kept).
const encodeKey = (key: string) =>
  key
    .split("/")
    .map((s) =>
      encodeURIComponent(s).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/");

/** The regional virtual-hosted endpoint (opt-in regions such as me-central-1 need it). */
export const s3Host = (t: Pick<S3Target, "bucket" | "region">) =>
  `${t.bucket}.s3.${t.region}.amazonaws.com`;

async function s3(
  t: S3Target,
  method: "PUT" | "GET" | "DELETE",
  key: string,
  opts: { query?: string; body?: Buffer; contentType?: string } = {},
): Promise<Response> {
  const host = s3Host(t);
  const path = `/${encodeKey(key)}`;
  const payloadHash = sha256(opts.body ?? "");
  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate(new Date()),
  };
  if (opts.contentType) headers["content-type"] = opts.contentType;
  if (t.sessionToken) headers["x-amz-security-token"] = t.sessionToken;
  const authorization = signV4({
    method,
    path,
    query: opts.query ?? "",
    headers,
    payloadHash,
    region: t.region,
    accessKeyId: t.accessKeyId,
    secretAccessKey: t.secretAccessKey,
  });
  const { host: _host, ...sent } = headers;
  const init: RequestInit = {
    method,
    headers: { ...sent, authorization },
    signal: AbortSignal.timeout(30_000),
  };
  if (opts.body) init.body = new Uint8Array(opts.body);
  return fetch(`https://${host}${path}${opts.query ? `?${opts.query}` : ""}`, init);
}

const fail = async (what: string, r: Response) => {
  // The S3 error code only (e.g. AccessDenied); the body never carries object content.
  const code = /<Code>([^<]+)<\/Code>/.exec(await r.text().catch(() => ""))?.[1] ?? "";
  return new Error(`s3 ${what} ${r.status} ${code}`.trim());
};

export async function putObject(t: S3Target, key: string, body: Buffer, contentType: string) {
  const r = await s3(t, "PUT", key, { body, contentType });
  if (!r.ok) throw await fail("put", r);
}

/** The object's tags, or null when the object doesn't exist. */
export async function objectTags(t: S3Target, key: string): Promise<Map<string, string> | null> {
  const r = await s3(t, "GET", key, { query: "tagging=" });
  if (r.status === 404) return null;
  if (!r.ok) throw await fail("tagging", r);
  const xml = await r.text();
  const tags = new Map<string, string>();
  for (const m of xml.matchAll(/<Tag>\s*<Key>([^<]*)<\/Key>\s*<Value>([^<]*)<\/Value>\s*<\/Tag>/g))
    tags.set(m[1]!, m[2]!);
  return tags;
}

export async function deleteObject(t: S3Target, key: string) {
  const r = await s3(t, "DELETE", key);
  if (!r.ok && r.status !== 404) throw await fail("delete", r);
}
