import { createHash, createHmac } from "node:crypto";

/*
 * AWS Signature Version 4 for one JSON POST (the SES v2 API) — a small helper on `node:crypto`,
 * so no AWS SDK is needed. Pure: the clock is passed in. Verified in `ses.test.ts` against the
 * worked example in AWS's "Signature Version 4 signing process" documentation.
 */

const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data, "utf8").digest();

export interface SigV4Input {
  method: string;
  host: string;
  /** Already URI-encoded path, starting with "/". */
  path: string;
  /** Already canonical (sorted, encoded) query string, or "". */
  query?: string;
  contentType: string;
  body: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Temporary credentials (STS / task role): sent as the signed header `x-amz-security-token`. */
  sessionToken?: string;
  now: Date;
}

/** `20150830T123600Z`. */
export const amzDate = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** The headers to send: `content-type`, `x-amz-date`, `x-amz-security-token` (with a session token), `authorization` (the caller sets `host`). */
export function signV4(i: SigV4Input): Record<string, string> {
  const date = amzDate(i.now);
  const day = date.slice(0, 8);
  const headers: Record<string, string> = {
    "content-type": i.contentType,
    host: i.host,
    "x-amz-date": date,
    ...(i.sessionToken ? { "x-amz-security-token": i.sessionToken } : {}),
  };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]!.trim()}\n`).join("");
  const signedHeaders = names.join(";");
  const canonical = [
    i.method,
    i.path,
    i.query ?? "",
    canonicalHeaders,
    signedHeaders,
    sha256Hex(i.body),
  ].join("\n");
  const scope = `${day}/${i.region}/${i.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256Hex(canonical)].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${i.secretAccessKey}`, day), i.region), i.service),
    "aws4_request",
  );
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex");
  return {
    "content-type": i.contentType,
    "x-amz-date": date,
    ...(i.sessionToken ? { "x-amz-security-token": i.sessionToken } : {}),
    authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}
