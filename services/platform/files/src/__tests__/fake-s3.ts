// Academorix file contract:
// Purpose: in-memory S3 for tests: multipart calls and presigned URLs, verifying every SigV4 signature with the key it was built with.
// Boundary: test helper; stores sizes and ETags only, never bytes; not imported by runtime code.
// Runtime: vitest (encore test)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { createHash } from "node:crypto";

import { canonicalQuery, encodeRfc3986, presignV4, signV4 } from "#lib/sigv4";
import { s3Host } from "../modules/files/functions/s3.function";
import type { FetchLike } from "../modules/files/functions/s3-multipart.function";

/*
 * An in-memory S3 for tests only (video-storage.test.ts, the files tests): it understands exactly
 * the calls s3-multipart.ts makes (create / list in-flight uploads / list parts / complete / abort
 * multipart, head, delete, list objects) and checks every request's SigV4 signature with the keys it
 * was made with, so a wrong canonical request or a wrong secret is caught here and not in AWS.
 * Parts and objects keep sizes and ETags only, never bytes, so a "3 GB" upload costs no memory.
 * Never imported by service code; it never opens a connection.
 */

export interface FakeS3Call {
  method: string;
  /** Decoded object key ("" for the bucket). */
  key: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: string;
  presigned: boolean;
}

interface Upload {
  key: string;
  uploadId: string;
  initiated: string;
  contentType: string;
  sse: string | null;
  parts: Map<number, { size: number; etag: string }>;
}

const S3_MIN_PART = 5 * 1024 * 1024;
const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });
const errorXml = (status: number, code: string) =>
  xml(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`, status);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export class FakeS3 {
  readonly uploads = new Map<string, Upload>();
  readonly objects = new Map<string, { size: number; etag: string }>();
  readonly calls: FakeS3Call[] = [];
  /** Bodies of every CompleteMultipartUpload received, in order. */
  readonly completeBodies: string[] = [];
  /** The most items a list answers in one page (so tests can see pagination). */
  pageSize = 1000;
  /** The fake's clock (presigned links expire against it). */
  clock = Date.UTC(2026, 10, 17, 12, 0, 0);
  private seq = 0;

  constructor(
    readonly opts: { bucket: string; region: string; accessKeyId: string; secretAccessKey: string },
  ) {}

  /** The injected `fetch` for `S3Env`. */
  readonly fetch: FetchLike = async (url, init) => this.handle(url, init ?? {});

  /** What the browser does with a presigned UploadPart link: send `sizeBytes` bytes to it. */
  async putPart(url: string, sizeBytes: number): Promise<number> {
    const r = await this.handle(
      url,
      { method: "PUT", headers: { "content-length": String(sizeBytes) } },
      sizeBytes,
    );
    return r.status;
  }

  /** Every call made so far, `method key` (and the multipart verbs) for compact assertions. */
  verbs(): string[] {
    return this.calls.map((c) => {
      const q = Object.keys(c.query).find((k) =>
        ["uploads", "uploadId", "list-type", "partNumber"].includes(k),
      );
      return `${c.method} ${c.key || "/"}${q ? `?${q}` : ""}`;
    });
  }

  private verify(
    method: string,
    u: URL,
    headers: Record<string, string>,
    q: Record<string, string>,
  ): "ok" | "denied" {
    // The path as S3 canonicalises it: decoded, then encoded once more.
    const path = `/${u.pathname
      .slice(1)
      .split("/")
      .map((s) => encodeRfc3986(decodeURIComponent(s)))
      .join("/")}`;
    const o = this.opts;
    if (q["X-Amz-Signature"]) {
      const { "X-Amz-Signature": sig, ...rest } = q;
      const extra = { ...rest };
      for (const k of [
        "X-Amz-Algorithm",
        "X-Amz-Credential",
        "X-Amz-Date",
        "X-Amz-Expires",
        "X-Amz-SignedHeaders",
      ])
        delete extra[k];
      const amz = rest["X-Amz-Date"] ?? "";
      const expires = Number(rest["X-Amz-Expires"]);
      const issued = Date.UTC(
        Number(amz.slice(0, 4)),
        Number(amz.slice(4, 6)) - 1,
        Number(amz.slice(6, 8)),
        Number(amz.slice(9, 11)),
        Number(amz.slice(11, 13)),
        Number(amz.slice(13, 15)),
      );
      if (!(this.clock >= issued && this.clock <= issued + expires * 1000)) return "denied";
      if (!rest["X-Amz-Credential"]?.startsWith(`${o.accessKeyId}/`)) return "denied";
      // A signed Content-Length binds the link to the body's real size (what the browser sends).
      const signedNames = (rest["X-Amz-SignedHeaders"] ?? "").split(";");
      if (signedNames.some((n) => n !== "host" && n !== "content-length")) return "denied";
      const withLength = signedNames.includes("content-length");
      const want = presignV4({
        method,
        host: s3Host(o),
        path,
        query: extra,
        amz,
        expiresSeconds: expires,
        region: o.region,
        accessKeyId: o.accessKeyId,
        secretAccessKey: o.secretAccessKey,
        ...(withLength ? { contentLength: Number(headers["content-length"] ?? NaN) } : {}),
      }).split("X-Amz-Signature=")[1];
      return want === sig ? "ok" : "denied";
    }
    const auth = headers["authorization"] ?? "";
    const signed = /SignedHeaders=([^,]+)/.exec(auth)?.[1]?.split(";") ?? [];
    const signedHeaders: Record<string, string> = {};
    for (const n of signed) signedHeaders[n] = n === "host" ? s3Host(o) : (headers[n] ?? "");
    const want = signV4({
      method,
      path,
      query: canonicalQuery(q),
      headers: signedHeaders,
      payloadHash: headers["x-amz-content-sha256"] ?? "",
      region: o.region,
      accessKeyId: o.accessKeyId,
      secretAccessKey: o.secretAccessKey,
    });
    return want === auth ? "ok" : "denied";
  }

  private async handle(url: string, init: RequestInit, putSize?: number): Promise<Response> {
    const u = new URL(url);
    const method = (init.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>))
      headers[k.toLowerCase()] = v;
    const body = typeof init.body === "string" ? init.body : "";
    const q: Record<string, string> = {};
    for (const [k, v] of u.searchParams) q[k] = v;
    const key = decodeURIComponent(u.pathname.slice(1));
    this.calls.push({ method, key, query: q, headers, body, presigned: !!q["X-Amz-Signature"] });
    if (u.host !== s3Host(this.opts)) return errorXml(403, "AccessDenied");
    if (body && headers["x-amz-content-sha256"] !== createHash("sha256").update(body).digest("hex"))
      return errorXml(400, "XAmzContentSHA256Mismatch");
    if (this.verify(method, u, headers, q) !== "ok") return errorXml(403, "SignatureDoesNotMatch");

    // UploadPart (the browser's presigned PUT).
    if (method === "PUT" && q["uploadId"] && q["partNumber"]) {
      const up = this.uploads.get(q["uploadId"]);
      if (!up || up.key !== key) return errorXml(404, "NoSuchUpload");
      const n = Number(q["partNumber"]);
      if (!Number.isInteger(n) || n < 1 || n > 10_000) return errorXml(400, "InvalidArgument");
      const size = putSize ?? 0;
      if (size > 5 * 1024 ** 3) return errorXml(400, "EntityTooLarge");
      up.parts.set(n, {
        size,
        etag: createHash("md5")
          .update(`${up.uploadId}/${n}/${size}/${++this.seq}`)
          .digest("hex"),
      });
      return new Response(null, { status: 200 });
    }

    // Bucket level.
    if (key === "") {
      if (method === "GET" && "uploads" in q) return this.listUploads(q);
      if (method === "GET" && q["list-type"] === "2") return this.listObjects(q);
      return errorXml(400, "InvalidRequest");
    }

    if (method === "POST" && "uploads" in q) {
      const uploadId = `up-${++this.seq}-${createHash("sha1").update(key).digest("hex").slice(0, 8)}`;
      this.uploads.set(uploadId, {
        key,
        uploadId,
        initiated: new Date(this.clock + this.seq).toISOString(),
        contentType: headers["content-type"] ?? "",
        sse: headers["x-amz-server-side-encryption"] ?? null,
        parts: new Map(),
      });
      return xml(
        `<InitiateMultipartUploadResult><Bucket>${this.opts.bucket}</Bucket><Key>${esc(key)}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`,
      );
    }
    if (method === "GET" && q["uploadId"]) return this.listParts(key, q);
    if (method === "POST" && q["uploadId"]) return this.complete(key, q["uploadId"], body);
    if (method === "DELETE" && q["uploadId"]) {
      const up = this.uploads.get(q["uploadId"]);
      if (!up || up.key !== key) return errorXml(404, "NoSuchUpload");
      this.uploads.delete(q["uploadId"]);
      return new Response(null, { status: 204 });
    }
    if (method === "HEAD") {
      const o = this.objects.get(key);
      return o
        ? new Response(null, { status: 200, headers: { "content-length": String(o.size) } })
        : new Response(null, { status: 404 });
    }
    if (method === "DELETE") {
      this.objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (method === "GET") {
      const o = this.objects.get(key);
      return o ? new Response("", { status: 200 }) : errorXml(404, "NoSuchKey");
    }
    return errorXml(400, "InvalidRequest");
  }

  private listUploads(q: Record<string, string>): Response {
    const prefix = q["prefix"] ?? "";
    const all = [...this.uploads.values()]
      .filter((u) => u.key.startsWith(prefix))
      .sort((a, b) => (a.key + a.uploadId < b.key + b.uploadId ? -1 : 1));
    const after = q["upload-id-marker"]
      ? all.findIndex((u) => u.key === q["key-marker"] && u.uploadId === q["upload-id-marker"]) + 1
      : 0;
    const max = Math.min(Number(q["max-uploads"] ?? 1000), this.pageSize);
    const page = all.slice(after, after + max);
    const truncated = after + max < all.length;
    const last = page[page.length - 1];
    return xml(
      `<ListMultipartUploadsResult><Bucket>${this.opts.bucket}</Bucket><Prefix>${esc(prefix)}</Prefix>` +
        `<IsTruncated>${truncated}</IsTruncated>` +
        (truncated && last
          ? `<NextKeyMarker>${esc(last.key)}</NextKeyMarker><NextUploadIdMarker>${last.uploadId}</NextUploadIdMarker>`
          : "") +
        page
          .map(
            (u) =>
              `<Upload><Key>${esc(u.key)}</Key><UploadId>${u.uploadId}</UploadId><Initiated>${u.initiated}</Initiated></Upload>`,
          )
          .join("") +
        `</ListMultipartUploadsResult>`,
    );
  }

  private listParts(key: string, q: Record<string, string>): Response {
    const up = this.uploads.get(q["uploadId"]!);
    if (!up || up.key !== key) return errorXml(404, "NoSuchUpload");
    const all = [...up.parts.entries()].sort(([a], [b]) => a - b);
    const marker = Number(q["part-number-marker"] ?? 0);
    const rest = all.filter(([n]) => n > marker);
    const max = Math.min(Number(q["max-parts"] ?? 1000), this.pageSize);
    const page = rest.slice(0, max);
    const truncated = rest.length > page.length;
    return xml(
      `<ListPartsResult><Bucket>${this.opts.bucket}</Bucket><Key>${esc(key)}</Key><UploadId>${up.uploadId}</UploadId>` +
        `<IsTruncated>${truncated}</IsTruncated>` +
        (truncated
          ? `<NextPartNumberMarker>${page[page.length - 1]![0]}</NextPartNumberMarker>`
          : "") +
        page
          .map(
            ([n, p]) =>
              `<Part><PartNumber>${n}</PartNumber><LastModified>2026-11-17T12:00:00.000Z</LastModified><ETag>&quot;${p.etag}&quot;</ETag><Size>${p.size}</Size></Part>`,
          )
          .join("") +
        `</ListPartsResult>`,
    );
  }

  private complete(key: string, uploadId: string, body: string): Response {
    const up = this.uploads.get(uploadId);
    if (!up || up.key !== key) return errorXml(404, "NoSuchUpload");
    this.completeBodies.push(body);
    const listed = [
      ...body.matchAll(/<Part><PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag><\/Part>/g),
    ].map((m) => ({ n: Number(m[1]), etag: m[2]!.replace(/&quot;|"/g, "") }));
    if (!listed.length || !body.startsWith("<CompleteMultipartUpload>"))
      return errorXml(400, "MalformedXML");
    let total = 0;
    for (const [i, p] of listed.entries()) {
      if (i > 0 && p.n <= listed[i - 1]!.n) return errorXml(400, "InvalidPartOrder");
      const have = up.parts.get(p.n);
      if (!have || have.etag !== p.etag) return errorXml(400, "InvalidPart");
      if (i < listed.length - 1 && have.size < S3_MIN_PART) return errorXml(400, "EntityTooSmall");
      total += have.size;
    }
    this.objects.set(key, {
      size: total,
      etag:
        createHash("md5")
          .update(listed.map((p) => p.etag).join(""))
          .digest("hex") + `-${listed.length}`,
    });
    this.uploads.delete(uploadId);
    // S3 answers 200 with a result document.
    return xml(
      `<CompleteMultipartUploadResult><Bucket>${this.opts.bucket}</Bucket><Key>${esc(key)}</Key></CompleteMultipartUploadResult>`,
    );
  }

  private listObjects(q: Record<string, string>): Response {
    const prefix = q["prefix"] ?? "";
    const all = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const after = q["continuation-token"] ? all.filter((k) => k > q["continuation-token"]!) : all;
    const max = Math.min(Number(q["max-keys"] ?? 1000), this.pageSize);
    const page = after.slice(0, max);
    const truncated = after.length > page.length;
    return xml(
      `<ListBucketResult><Name>${this.opts.bucket}</Name><Prefix>${esc(prefix)}</Prefix>` +
        `<IsTruncated>${truncated}</IsTruncated>` +
        (truncated
          ? `<NextContinuationToken>${esc(page[page.length - 1]!)}</NextContinuationToken>`
          : "") +
        page
          .map(
            (k) =>
              `<Contents><Key>${esc(k)}</Key><Size>${this.objects.get(k)!.size}</Size></Contents>`,
          )
          .join("") +
        `</ListBucketResult>`,
    );
  }
}
