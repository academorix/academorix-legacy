// Academorix file contract:
// Purpose: an in-memory GCS (JSON API, resumable sessions with pinned or open size and chunked PUTs, object metadata and bytes, delete, list, V4 signed PUTs checked against their signature) and a fake runtime identity, for the Doha video store's tests.
// Boundary: tests only; no network, no real bucket, no real token; holds made-up bytes counts, never video.
// Runtime: vitest (plain or encore test)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { createHash } from "node:crypto";

import { encodeRfc3986 } from "#lib/sigv4";
import type { FetchLike, GcsIdentity } from "../modules/files/functions/gcs-video.function";

export const FAKE_GCS_TOKEN = "fake-gcs-token-never-real";
export const FAKE_GCS_EMAIL = "video-store@academorix-test.iam.gserviceaccount.com";

/** A made-up runtime identity: a fixed token, an email, and a "signature" that is a SHA-256. */
export function fakeGcsIdentity(): GcsIdentity & { signed: string[] } {
  const signed: string[] = [];
  return {
    signed,
    accessToken: async () => FAKE_GCS_TOKEN,
    email: async () => FAKE_GCS_EMAIL,
    async signBlob(bytes) {
      signed.push(new TextDecoder().decode(bytes));
      return new Uint8Array(createHash("sha256").update(bytes).digest());
    },
  };
}

interface Session {
  id: string;
  name: string;
  /** The pinned size, or -1 for a session whose size comes with its last chunk. */
  size: number;
  /** Bytes the server sent itself in chunks (a copy). */
  chunks?: Uint8Array[];
  mime: string;
  received: number;
  origin: string | null;
}

export interface FakeGcsCall {
  method: string;
  url: string;
  headers: Record<string, string>;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const gcsError = (status: number, reason: string) =>
  json(status, { error: { code: status, message: "fake", errors: [{ reason }] } });

/**
 * One bucket. `fetch` answers the calls the store makes; `upload` plays the uploader's side of a
 * session (what the browser does with the session URI). Every call is recorded with its headers.
 */
export class FakeGcs {
  readonly objects = new Map<string, { size: number; contentType: string; bytes?: Uint8Array }>();
  readonly sessions = new Map<string, Session>();
  readonly calls: FakeGcsCall[] = [];
  location = "ME-CENTRAL1";
  locationType = "region";
  /** Items per list page (small in tests, so paging is exercised). */
  pageSize = 1000;
  private seq = 0;

  constructor(readonly bucket: string) {}

  readonly fetch: FetchLike = async (url, init = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>))
      headers[k.toLowerCase()] = v;
    this.calls.push({ method, url, headers });
    const u = new URL(url);
    if (u.host !== "storage.googleapis.com") return gcsError(404, "notFound");
    if (headers["authorization"] !== `Bearer ${FAKE_GCS_TOKEN}`) return gcsError(401, "authError");
    const base = `/storage/v1/b/${this.bucket}`;
    const upBase = `/upload${base}/o`;
    if (u.pathname === upBase && method === "POST") return this.start(u, headers, init.body);
    if (u.pathname === upBase && method === "PUT") return this.chunk(u, headers, init.body);
    if (u.pathname === upBase && method === "DELETE") {
      const cancelled = this.sessions.delete(u.searchParams.get("upload_id") ?? "");
      return cancelled ? new Response(null, { status: 499 }) : gcsError(404, "notFound");
    }
    if (u.pathname === base && method === "GET")
      return json(200, { location: this.location, locationType: this.locationType });
    if (u.pathname === `${base}/o` && method === "GET") return this.list(u);
    if (u.pathname.startsWith(`${base}/o/`)) {
      const name = decodeURIComponent(u.pathname.slice(`${base}/o/`.length));
      const o = this.objects.get(name);
      if (method === "GET" && u.searchParams.get("alt") === "media")
        return o
          ? new Response(Buffer.from(o.bytes ?? new Uint8Array(o.size)), {
              status: 200,
              headers: { "content-type": o.contentType },
            })
          : gcsError(404, "notFound");
      if (method === "GET")
        return o ? json(200, { size: String(o.size) }) : gcsError(404, "notFound");
      if (method === "DELETE") {
        if (!o) return gcsError(404, "notFound");
        this.objects.delete(name);
        return new Response(null, { status: 204 });
      }
    }
    return gcsError(404, "notFound");
  };

  private start(u: URL, h: Record<string, string>, body: unknown): Response {
    const name = u.searchParams.get("name") ?? "";
    if (u.searchParams.get("uploadType") !== "resumable") return gcsError(400, "invalid");
    if (u.searchParams.get("ifGenerationMatch") === "0" && this.objects.has(name))
      return gcsError(412, "conditionNotMet");
    const meta = JSON.parse(String(body ?? "{}")) as { name?: string; contentType?: string };
    const pinned = h["x-upload-content-length"];
    const size = pinned === undefined ? -1 : Number(pinned);
    if (meta.name !== name || !Number.isSafeInteger(size)) return gcsError(400, "invalid");
    const id = `fake-session-${++this.seq}`;
    this.sessions.set(id, {
      id,
      name,
      size,
      mime: h["x-upload-content-type"] ?? "",
      received: 0,
      origin: h["origin"] ?? null,
    });
    const location =
      `https://storage.googleapis.com/upload/storage/v1/b/${this.bucket}/o?uploadType=resumable` +
      `&name=${encodeURIComponent(name)}&upload_id=${id}`;
    return new Response(null, { status: 200, headers: { location } });
  }

  /**
   * A chunk the server sends itself (`Content-Range: bytes a-b/total`, or `/*` while the total is unknown): in order,
   * every chunk but the last a multiple of 256 KiB, the total equal to a pinned size. 308 while incomplete, 200 when
   * the object is created (create only).
   */
  private chunk(u: URL, h: Record<string, string>, body: unknown): Response {
    const s = this.sessions.get(u.searchParams.get("upload_id") ?? "");
    if (!s) return gcsError(404, "notFound");
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(0);
    const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(h["content-range"] ?? "");
    if (!m) return gcsError(400, "invalid");
    const from = Number(m[1]);
    const to = Number(m[2]);
    const total = m[3] === "*" ? null : Number(m[3]);
    if (from !== s.received || to - from + 1 !== bytes.length) return gcsError(400, "invalid");
    if (total === null && bytes.length % (256 * 1024) !== 0) return gcsError(400, "invalid");
    if (total !== null && s.size >= 0 && total !== s.size) return gcsError(400, "invalid");
    (s.chunks ??= []).push(bytes);
    s.received += bytes.length;
    if (total === null || s.received < total) return new Response(null, { status: 308 });
    this.sessions.delete(s.id);
    if (this.objects.has(s.name)) return gcsError(412, "conditionNotMet");
    this.objects.set(s.name, {
      size: s.received,
      contentType: s.mime,
      bytes: Buffer.concat(s.chunks),
    });
    return json(200, { name: s.name, size: String(s.received) });
  }

  private list(u: URL): Response {
    const prefix = u.searchParams.get("prefix") ?? "";
    const all = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const from = Number(u.searchParams.get("pageToken") ?? "0");
    const page = all.slice(from, from + this.pageSize);
    const next = from + this.pageSize < all.length ? String(from + this.pageSize) : undefined;
    return json(200, {
      ...(page.length ? { items: page.map((name) => ({ name })) } : {}),
      ...(next ? { nextPageToken: next } : {}),
    });
  }

  /**
   * A writer's side of a V4 signed PUT (what the worker does with an output URL): the signature is
   * rebuilt from the URL and the headers sent (the fake identity signs with a SHA-256 of the string
   * to sign), every signed header must be sent with its signed value, an expired URL is refused,
   * and `x-goog-if-generation-match: 0` refuses an object that is already there (412). Answers
   * the status GCS would; on 200 the object is stored with the sent content type.
   */
  put(url: string, sent: Record<string, string>, bytes: Uint8Array, now = new Date()): number {
    const u = new URL(url);
    const headers: Record<string, string> = { host: u.host };
    for (const [k, v] of Object.entries(sent)) headers[k.toLowerCase()] = v;
    if (u.host !== "storage.googleapis.com") return 404;
    const prefix = `/${this.bucket}/`;
    if (!u.pathname.startsWith(prefix)) return 404;
    const name = decodeURIComponent(u.pathname.slice(prefix.length));
    const q = Object.fromEntries(u.searchParams.entries());
    const signedNames = (q["X-Goog-SignedHeaders"] ?? "").split(";").filter(Boolean);
    if (!signedNames.includes("host")) return 403;
    for (const n of signedNames) if (headers[n] === undefined) return 403;
    const { "X-Goog-Signature": signature, ...rest } = q;
    const query = Object.entries(rest)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join("&");
    const canonical = [
      "PUT",
      u.pathname,
      query,
      ...signedNames.map((n) => `${n}:${(headers[n] ?? "").trim()}`),
      "",
      signedNames.join(";"),
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const date = q["X-Goog-Date"] ?? "";
    const scope = (q["X-Goog-Credential"] ?? "").split("/").slice(1).join("/");
    const toSign = [
      "GOOG4-RSA-SHA256",
      date,
      scope,
      createHash("sha256").update(canonical).digest("hex"),
    ].join("\n");
    if (createHash("sha256").update(toSign).digest("hex") !== signature) return 403;
    const at = Date.parse(
      `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`,
    );
    if (!(now.getTime() <= at + Number(q["X-Goog-Expires"] ?? 0) * 1000)) return 400;
    if (headers["x-goog-if-generation-match"] === "0" && this.objects.has(name)) return 412;
    this.objects.set(name, {
      size: bytes.length,
      contentType: headers["content-type"] ?? "application/octet-stream",
      bytes,
    });
    return 200;
  }

  /**
   * The uploader's side: send `bytes` more bytes to the session (default: the rest). Answers the
   * status GCS would (308 while incomplete, 200 when the object is created, 404 for no session,
   * 400 when the total doesn't match the pinned size).
   */
  upload(sessionUrl: string, bytes?: number, total?: number): number {
    const id = new URL(sessionUrl).searchParams.get("upload_id") ?? "";
    const s = this.sessions.get(id);
    if (!s) return 404;
    if ((total ?? s.size) !== s.size) return 400;
    s.received = Math.min(s.size, s.received + (bytes ?? s.size - s.received));
    if (s.received < s.size) return 308;
    this.sessions.delete(id);
    if (this.objects.has(s.name)) return 412;
    this.objects.set(s.name, { size: s.size, contentType: s.mime });
    return 200;
  }
}
