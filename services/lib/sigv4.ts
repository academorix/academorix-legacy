import { createHash, createHmac } from "node:crypto";

/*
 * AWS Signature V4 over `fetch`, no SDK (ADR 0004, ADR 0024): the S3 scan client
 * (platform/files/s3.ts) and the Textract adapter (platform/ocr/src/modules/ocr/drivers/textract.driver.ts) sign with this.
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
  let key: Buffer = hmac(`AWS4${opts.secretAccessKey}`, day);
  for (const part of [opts.region, service, "aws4_request"]) key = hmac(key, part);
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${scope},SignedHeaders=${names.join(";")},Signature=${signature}`;
}
