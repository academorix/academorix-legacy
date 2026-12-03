import { EMAIL_MAX_RAW, type MailStore, type StoredObjectRef } from "./email-rule";
import {
  amzDate,
  canonicalQuery,
  encodeRfc3986,
  sha256Hex,
  signV4,
} from "../../../../../../../platform/service-kit/sigv4";

/*
 * ACA-3137 — the assistant's inbound-mail bucket, read over S3's REST API with SigV4 (no SDK, the
 * signer in platform/service-kit/sigv4.ts). The bucket is SES Mail Manager's private, SSE-KMS
 * bucket in the configured self-host region (infra/selfhost/src/mail-ingress.ts, the stack's
 * `-c region`). The caller passes that region (service-kit `activeSelfHostRegion`, ACA-3982 wave r3:
 * the active region from the host's `ACADEMORIX_SELFHOST_REGION`, with the `AWS_REGION` academorix-up
 * hands the app only as a check that must agree); nothing here defaults to a region, so the raw mail
 * is read only through the endpoint of the region it was stored in.
 *
 * Credentials are the production-selfhost host's instance role, read from the instance metadata
 * service (IMDSv2: a session token first, then the role's temporary keys; the host allows two hops
 * so the app container reaches it). The role may only list the prefix, get and delete its objects,
 * and decrypt with the data key via S3 for this one bucket. Nothing here logs a key, an object key
 * or a byte of a message; an error names the S3 operation and status only.
 */

const IMDS = "http://169.254.169.254";
const EMPTY_SHA256 = sha256Hex("");

/** Temporary credentials (the instance role's). */
export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Epoch ms after which they are fetched again (NaN = never cached). */
  expiresAt: number;
}

export interface MailStoreOptions {
  bucket: string;
  /** The configured self-host region the bucket lives in (its endpoint and the SigV4 scope). */
  region: string;
  /** Defaults to the global fetch (tests pass a fake). */
  fetch?: typeof fetch;
  /** Defaults to the instance role through IMDSv2 (tests pass fixed ones). */
  credentials?: () => Promise<AwsCredentials>;
  now?: () => number;
}

/**
 * The instance role's credentials through IMDSv2, cached until five minutes before they expire.
 * @throws when the metadata service doesn't answer (not on the self-host host).
 */
export function imdsCredentials(
  f: typeof fetch = fetch,
  now: () => number = Date.now,
): () => Promise<AwsCredentials> {
  let cached: AwsCredentials | null = null;
  return async () => {
    if (cached && now() < cached.expiresAt - 5 * 60_000) return cached;
    const timeout = () => AbortSignal.timeout(2000);
    const tokenRes = await f(`${IMDS}/latest/api/token`, {
      method: "PUT",
      headers: { "X-aws-ec2-metadata-token-ttl-seconds": "300" },
      signal: timeout(),
    });
    if (!tokenRes.ok) throw new Error(`imds token ${tokenRes.status}`);
    const headers = { "X-aws-ec2-metadata-token": await tokenRes.text() };
    const base = `${IMDS}/latest/meta-data/iam/security-credentials/`;
    const roleRes = await f(base, { headers, signal: timeout() });
    if (!roleRes.ok) throw new Error(`imds role ${roleRes.status}`);
    const role = (await roleRes.text()).split("\n")[0]?.trim() ?? "";
    if (!/^[\w+=,.@-]{1,128}$/.test(role)) throw new Error("imds role name");
    const credRes = await f(`${base}${role}`, { headers, signal: timeout() });
    if (!credRes.ok) throw new Error(`imds credentials ${credRes.status}`);
    const c = (await credRes.json()) as Record<string, unknown>;
    if (typeof c.AccessKeyId !== "string" || typeof c.SecretAccessKey !== "string")
      throw new Error("imds credentials shape");
    cached = {
      accessKeyId: c.AccessKeyId,
      secretAccessKey: c.SecretAccessKey,
      ...(typeof c.Token === "string" ? { sessionToken: c.Token } : {}),
      expiresAt: typeof c.Expiration === "string" ? Date.parse(c.Expiration) : Number.NaN,
    };
    return cached;
  };
}

const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const xmlText = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return XML_ENTITIES[e.toLowerCase()] ?? m;
  });

/** ListObjectsV2's XML as object refs (key, size, LastModified). */
export function parseListObjects(xml: string): StoredObjectRef[] {
  const out: StoredObjectRef[] = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const body = m[1] ?? "";
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(body)?.[1];
    if (key === undefined) continue;
    const size = Number(/<Size>(\d+)<\/Size>/.exec(body)?.[1] ?? Number.NaN);
    const modified = Date.parse(/<LastModified>([^<]+)<\/LastModified>/.exec(body)?.[1] ?? "");
    out.push({ key: xmlText(key), size: Number.isFinite(size) ? size : 0, lastModified: modified });
  }
  return out;
}

const keyPath = (key: string) => `/${key.split("/").map(encodeRfc3986).join("/")}`;

/** The live store over one bucket, in the bucket's (the configured self-host) region. */
export function s3MailStore(o: MailStoreOptions): MailStore {
  const f = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const credentials = o.credentials ?? imdsCredentials(f, now);
  const region = o.region;
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new Error("mail store region");
  const host = `${o.bucket}.s3.${region}.amazonaws.com`;

  async function call(method: "GET" | "DELETE", path: string, query = ""): Promise<Response> {
    const c = await credentials();
    const headers: Record<string, string> = {
      host,
      "x-amz-content-sha256": EMPTY_SHA256,
      "x-amz-date": amzDate(new Date(now())),
    };
    if (c.sessionToken) headers["x-amz-security-token"] = c.sessionToken;
    const authorization = signV4({
      method,
      path,
      query,
      headers,
      payloadHash: EMPTY_SHA256,
      region,
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
    });
    const { host: _host, ...sent } = headers;
    return f(`https://${host}${path}${query ? `?${query}` : ""}`, {
      method,
      headers: { ...sent, authorization },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  }

  return {
    async list(prefix, max) {
      const query = canonicalQuery({
        "list-type": "2",
        "max-keys": String(Math.max(1, Math.min(1000, max))),
        prefix,
      });
      const r = await call("GET", "/", query);
      if (!r.ok) throw new Error(`s3 list ${r.status}`);
      return parseListObjects(await r.text());
    },
    async get(key) {
      const r = await call("GET", keyPath(key));
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`s3 get ${r.status}`);
      const length = Number(r.headers.get("content-length") ?? "0");
      if (length > EMAIL_MAX_RAW) throw new Error("s3 get too large");
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.byteLength > EMAIL_MAX_RAW) throw new Error("s3 get too large");
      return bytes;
    },
    async remove(key) {
      const r = await call("DELETE", keyPath(key));
      if (!r.ok && r.status !== 404) throw new Error(`s3 delete ${r.status}`);
    },
  };
}
