import { createServer, request as httpRequest, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  CancelledError,
  NetworkError,
  RESUMABLE_FROM_BYTES,
  fetchDownload,
  isApiError,
  uploadBytes,
  type ApiError,
  type UploadTicket,
} from "../index";
import { reasonCode } from "../core/reason-codes";

/*
 * Bytes to and from a real object store over HTTP: a local server that plays the signed URLs of
 * S3 / R2 (a PUT of the whole file, a resumable PUT in parts with `Content-Range`, a signed GET, the
 * platform error body of an expired URL), reached by `uploadBytes` and `fetchDownload` the way the app
 * reaches them: `XMLHttpRequest` for a PUT in a browser (progress, abort) and `fetch` otherwise.
 * Nothing but the ticket's own headers goes to a signed URL: no cookie, no request id.
 */

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
}

const objects = new Map<string, Buffer>();
const seen: Seen[] = [];
let failNextPart = false;
let server: Server;
let origin = "";

/** An object store's refusal, in the platform's body: the reason is the stable code in `details.fields`. */
const envelope = (code: string, message: string, reason?: string) =>
  JSON.stringify({
    code,
    message,
    details: reason ? { fields: [{ field: "code", message: reasonCode(reason) }] } : null,
  });

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://store.local");
    seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers });
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("aborted", () => undefined);
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const send = (status: number, text = "", headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(text);
      };
      if (url.pathname === "/stall") return; // never answers: the caller aborts
      if (url.pathname === "/expired")
        return send(403, envelope("permission_denied", "This link ended.", "expired"));
      if (url.pathname === "/too-large")
        return send(400, envelope("invalid_argument", "Too large.", "too_large"));
      if (req.method === "GET") {
        const name = url.pathname.replace("/file/", "");
        const bytes = objects.get(name);
        if (!bytes) return send(404, envelope("not_found", "Not found."));
        res.writeHead(200, { "Content-Type": "application/pdf" });
        return void res.end(bytes);
      }
      if (req.method === "PUT" && url.pathname.startsWith("/upload/")) {
        const name = url.pathname.replace("/upload/", "");
        const have = objects.get(name) ?? Buffer.alloc(0);
        const range = req.headers["content-range"];
        if (!range) {
          objects.set(name, body);
          return send(200, "{}");
        }
        const ask = /^bytes \*\/(\d+)$/.exec(range);
        const part = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
        if (ask) return send(308, "", have.length ? { Range: `bytes=0-${have.length - 1}` } : {});
        if (!part) return send(400, envelope("invalid_argument", "Bad range.", "bad_range"));
        if (failNextPart) {
          failNextPart = false;
          return send(503, envelope("unavailable", "Try again."));
        }
        if (Number(part[1]) !== have.length)
          return send(400, envelope("invalid_argument", "Bad range.", "bad_range"));
        const all = Buffer.concat([have, body]);
        objects.set(name, all);
        if (all.length === Number(part[3])) return send(200, "{}");
        return send(308, "", { Range: `bytes=0-${all.length - 1}` });
      }
      send(404, envelope("not_found", "Not found."));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  vi.unstubAllGlobals();
  seen.length = 0;
  objects.clear();
  failNextPart = false;
});

const ticket = (path: string, extra: Partial<UploadTicket> = {}): UploadTicket => ({
  uploadId: "upl_1",
  url: `${origin}${path}?X-Sig=abc123&X-Expires=1794820500`,
  method: "PUT",
  headers: { "Content-Type": "application/pdf" },
  expiresAt: "2026-11-16T09:15:00.000Z",
  maxSize: 20_000_000,
  ...extra,
});

const bytesOf = (n: number) => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = (i * 31 + 7) & 255;
  return out;
};
const blobOf = (b: Uint8Array) => new Blob([b as BlobPart], { type: "application/pdf" });

/** What `addEventListener` and the events of a request need: listeners by type, fired in the order they were added. */
class FakeTarget {
  private listeners = new Map<string, ((event: never) => void)[]>();
  addEventListener(type: string, fn: (event: never) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  protected emit(type: string, event: unknown = {}) {
    for (const fn of this.listeners.get(type) ?? []) (fn as (e: unknown) => void)(event);
  }
}

class FakeUpload extends FakeTarget {
  progress(e: { lengthComputable: boolean; loaded: number; total: number }) {
    this.emit("progress", e);
  }
}

/** `XMLHttpRequest` for Node: the same events a browser fires (upload progress, load, abort, error). */
class FakeXHR extends FakeTarget {
  upload = new FakeUpload();
  responseType = "";
  status = 0;
  responseText = "";
  private method = "GET";
  private url = "";
  private headers: Record<string, string> = {};
  private response = "";
  private req: ReturnType<typeof httpRequest> | undefined;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  getAllResponseHeaders() {
    return this.response;
  }
  abort() {
    this.req?.destroy();
    this.emit("abort");
  }
  send(body: Blob | undefined) {
    void (async () => {
      const bytes = body ? Buffer.from(await body.arrayBuffer()) : Buffer.alloc(0);
      const req = httpRequest(this.url, { method: this.method, headers: this.headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          this.status = res.statusCode ?? 0;
          this.responseText = Buffer.concat(chunks).toString("utf8");
          this.response = Object.entries(res.headers)
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join("\r\n");
          this.emit("load");
        });
      });
      this.req = req;
      req.on("error", () => {
        if (!req.destroyed || this.status === 0) this.emit("error");
      });
      // Write in slices, so progress is reported as the bytes leave.
      const slice = Math.max(1, Math.ceil(bytes.length / 8));
      let sent = 0;
      while (sent < bytes.length && !req.destroyed) {
        const next = bytes.subarray(sent, sent + slice);
        sent += next.length;
        req.write(next);
        this.upload.progress({ lengthComputable: true, loaded: sent, total: bytes.length });
        await new Promise((r) => setTimeout(r, 1));
      }
      req.end();
    })();
  }
}

describe("a PUT to a signed URL over fetch (no XMLHttpRequest)", () => {
  it("sends the bytes with the ticket's headers and nothing else, and reports the start and the end", async () => {
    const data = bytesOf(50_000);
    const progress: number[] = [];
    const out = await uploadBytes(ticket("/upload/a"), blobOf(data), {
      onProgress: (p) => progress.push(p.sent),
    });
    expect(out).toEqual({ sent: 50_000 });
    expect(Buffer.compare(objects.get("a")!, Buffer.from(data))).toBe(0);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(50_000);
    const put = seen.find((s) => s.method === "PUT")!;
    expect(put.url).toContain("X-Sig=abc123");
    expect(put.headers["content-type"]).toBe("application/pdf");
    // A signed URL is not the API: no cookie, no request id, no CSRF or idempotency header goes to it.
    for (const h of [
      "cookie",
      "authorization",
      "x-request-id",
      "x-oversight-request",
      "idempotency-key",
    ])
      expect(put.headers[h], h).toBeUndefined();
  });

  it("maps an expired signed URL to permission_denied with its reason", async () => {
    const e = await uploadBytes(ticket("/expired"), blobOf(bytesOf(10))).catch((x) => x);
    expect(isApiError(e, "permission_denied")).toBe(true);
    expect((e as ApiError).reason).toBe("expired");
  });

  it("maps a refused size to invalid_argument", async () => {
    const e = await uploadBytes(ticket("/too-large"), blobOf(bytesOf(10))).catch((x) => x);
    expect(isApiError(e, "invalid_argument")).toBe(true);
    expect((e as ApiError).reason).toBe("too_large");
  });

  it("rejects an abort in flight with CancelledError", async () => {
    const controller = new AbortController();
    const pending = uploadBytes(ticket("/stall"), blobOf(bytesOf(100)), {
      signal: controller.signal,
    }).catch((x) => x);
    await new Promise((r) => setTimeout(r, 30));
    controller.abort();
    expect(await pending).toBeInstanceOf(CancelledError);
  });

  it("says the store cannot be reached as the typed network error", async () => {
    const dead = createServer();
    await new Promise<void>((resolve) => dead.listen(0, "127.0.0.1", resolve));
    const port = (dead.address() as AddressInfo).port;
    await new Promise<void>((resolve) => dead.close(() => resolve()));
    const e = await uploadBytes(
      { ...ticket("/upload/x"), url: `http://127.0.0.1:${port}/upload/x` },
      blobOf(bytesOf(10)),
    ).catch((x) => x);
    expect(e).toBeInstanceOf(NetworkError);
  });
});

describe("a PUT over XMLHttpRequest (a browser): progress and abort", () => {
  it("reports progress while the bytes leave, up to the whole file", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXHR);
    const data = bytesOf(200_000);
    const progress: number[] = [];
    await uploadBytes(ticket("/upload/b"), blobOf(data), {
      onProgress: (p) => progress.push(p.sent),
    });
    expect(Buffer.compare(objects.get("b")!, Buffer.from(data))).toBe(0);
    expect(progress.length).toBeGreaterThan(4);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    expect(progress.at(-1)).toBe(200_000);
  });

  it("aborts the request in flight: CancelledError, and the store did not get the whole file", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXHR);
    const controller = new AbortController();
    const progress: number[] = [];
    const pending = uploadBytes(ticket("/stall"), blobOf(bytesOf(400_000)), {
      signal: controller.signal,
      onProgress: (p) => {
        progress.push(p.sent);
        if (p.sent > 0 && p.sent < 400_000) controller.abort();
      },
    }).catch((x) => x);
    expect(await pending).toBeInstanceOf(CancelledError);
    expect(progress.at(-1)).toBeLessThan(400_000);
    expect(objects.size).toBe(0);
  });

  it("maps a failed answer to the same ApiError", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXHR);
    const e = await uploadBytes(ticket("/expired"), blobOf(bytesOf(10))).catch((x) => x);
    expect((e as ApiError).reason).toBe("expired");
  });
});

describe("a resumable upload in parts", () => {
  const size = RESUMABLE_FROM_BYTES + 777_777;

  it("sends 2 MiB parts with Content-Range, asks the store first, and ends with every byte in place", async () => {
    const data = bytesOf(size);
    const progress: number[] = [];
    await uploadBytes(ticket("/upload/big"), blobOf(data), {
      chunkBytes: 2 * 1024 * 1024,
      onProgress: (p) => progress.push(p.sent),
    });
    expect(Buffer.compare(objects.get("big")!, Buffer.from(data))).toBe(0);
    const ranges = seen.map((s) => s.headers["content-range"]);
    expect(ranges[0]).toBe(`bytes */${size}`);
    expect(ranges.slice(1)).toEqual([
      `bytes 0-${2 * 1024 * 1024 - 1}/${size}`,
      `bytes ${2 * 1024 * 1024}-${4 * 1024 * 1024 - 1}/${size}`,
      `bytes ${4 * 1024 * 1024}-${size - 1}/${size}`,
    ]);
    expect(progress.at(-1)).toBe(size);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
  });

  it("goes on where the store stopped after a part failed: the next try asks and sends only the rest", async () => {
    const data = bytesOf(size);
    objects.set("big2", Buffer.from(data.subarray(0, 2 * 1024 * 1024)));
    failNextPart = true;
    const first = await uploadBytes(ticket("/upload/big2"), blobOf(data), {
      chunkBytes: 2 * 1024 * 1024,
    }).catch((x) => x);
    // The first part the store was asked for failed with a 503: an ApiError, not a half-written file.
    expect(isApiError(first, "unavailable")).toBe(true);
    seen.length = 0;
    await uploadBytes(ticket("/upload/big2"), blobOf(data), { chunkBytes: 2 * 1024 * 1024 });
    expect(Buffer.compare(objects.get("big2")!, Buffer.from(data))).toBe(0);
    const ranges = seen.map((s) => s.headers["content-range"]);
    expect(ranges[0]).toBe(`bytes */${size}`);
    expect(ranges[1]).toBe(`bytes ${2 * 1024 * 1024}-${4 * 1024 * 1024 - 1}/${size}`);
  });

  it("starts from the ticket's resumeFrom without asking", async () => {
    const data = bytesOf(size);
    objects.set("big3", Buffer.from(data.subarray(0, 3 * 1024 * 1024)));
    await uploadBytes(ticket("/upload/big3", { resumeFrom: 3 * 1024 * 1024 }), blobOf(data), {
      chunkBytes: 4 * 1024 * 1024,
    });
    expect(Buffer.compare(objects.get("big3")!, Buffer.from(data))).toBe(0);
    expect(seen.some((s) => s.headers["content-range"] === `bytes */${size}`)).toBe(false);
    expect(seen[0]!.headers["content-range"]).toBe(`bytes ${3 * 1024 * 1024}-${size - 1}/${size}`);
  });
});

describe("a signed download over fetch", () => {
  it("returns the bytes as a Blob of the file's type and sends no cookie or request id", async () => {
    const data = bytesOf(30_000);
    objects.set("doc", Buffer.from(data));
    const blob = await fetchDownload({
      url: `${origin}/file/doc?X-Sig=abc`,
      contentType: "application/pdf",
    });
    expect(blob.type).toBe("application/pdf");
    expect(Buffer.compare(Buffer.from(await blob.arrayBuffer()), Buffer.from(data))).toBe(0);
    for (const h of ["cookie", "x-request-id", "x-oversight-request"])
      expect(seen[0]!.headers[h], h).toBeUndefined();
  });

  it("maps a missing object to not_found and an abort to CancelledError", async () => {
    const e = await fetchDownload({
      url: `${origin}/file/none`,
      contentType: "application/pdf",
    }).catch((x) => x);
    expect(isApiError(e, "not_found")).toBe(true);
    const controller = new AbortController();
    controller.abort();
    expect(
      await fetchDownload(
        { url: `${origin}/file/doc`, contentType: "application/pdf" },
        { signal: controller.signal },
      ).catch((x) => x),
    ).toBeInstanceOf(CancelledError);
  });
});
