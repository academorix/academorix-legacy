import type { FileDownload, UploadTicket } from "../contracts/files";
import { RESUMABLE_FROM_BYTES, UPLOAD_CHUNK_BYTES } from "../contracts/files";
import { apiErrorFromWire, CancelledError, networkError, type WireHeaders } from "./errors";

/*
 * Moving bytes to and from the object store (apps/academorix/docs/src/internal/specs/oversight-api.md, "Files and exports").
 * The object store is not the API: a signed URL, HTTP statuses of its own, bytes in the body. This
 * file is the one place the package touches the network for bytes (`scripts/check-no-fixtures.mjs`
 * forbids `fetch` and `XMLHttpRequest` in the app), through a transport that tests and the fixture
 * adapter replace:
 *
 * - a URL whose origin an object store registered (`registerObjectStore`) is served by that store, in
 *   memory: the demo's fixture adapter registers its own, so the demo uploads and downloads for real
 *   without a network. This file names no scheme and holds no store, so a production build, whose
 *   graph never loads the fixture, carries none (`scripts/check-no-fixtures.mjs --dist`);
 * - any other URL goes over `XMLHttpRequest` (an upload, for its progress events) or `fetch`.
 */

export interface ObjectRequest {
  method: "PUT" | "GET";
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: Blob | Uint8Array;
  signal?: AbortSignal;
  /** Bytes of the body sent so far (an upload). */
  onProgress?: (sent: number, total: number) => void;
}

export interface ObjectResponse {
  status: number;
  headers: WireHeaders;
  /** The parsed JSON error body of a failed answer, when it has one. */
  body?: unknown;
  /** The bytes of a successful GET. */
  bytes?: Uint8Array;
}

export interface ObjectTransport {
  request(request: ObjectRequest): Promise<ObjectResponse>;
}

const registeredStores = new Map<string, ObjectTransport>();

/**
 * An in-memory object store registers under the origin of its URLs (`<scheme>//<host>`, such as the
 * origin of a signed URL it made), so `defaultTransport` reaches it without any network. Only the
 * fixture adapter calls it; the production graph never does.
 */
export function registerObjectStore(origin: string, transport: ObjectTransport): void {
  registeredStores.set(origin, transport);
}

/** The registered store that owns `url`, if any (always none when nothing registered). */
function storeFor(url: string): ObjectTransport | undefined {
  if (registeredStores.size === 0) return undefined;
  try {
    const parsed = new URL(url);
    return registeredStores.get(`${parsed.protocol}//${parsed.host}`);
  } catch {
    return undefined;
  }
}

const headersOf = (map: Record<string, string>): WireHeaders => ({
  get: (name) =>
    Object.entries(map).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null,
});

function parseHeaders(raw: string): WireHeaders {
  const map: Record<string, string> = {};
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const at = line.indexOf(":");
    if (at > 0) map[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return headersOf(map);
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** PUT over `XMLHttpRequest`: the only way a browser reports upload progress. */
function xhrRequest(req: ObjectRequest): Promise<ObjectResponse> {
  return new Promise((resolve, reject) => {
    if (req.signal?.aborted) return reject(new CancelledError());
    const xhr = new XMLHttpRequest();
    xhr.open(req.method, req.url);
    for (const [k, v] of Object.entries(req.headers)) xhr.setRequestHeader(k, v);
    xhr.responseType = "text";
    const onAbort = () => xhr.abort();
    req.signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => req.signal?.removeEventListener("abort", onAbort);
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable) req.onProgress?.(e.loaded, e.total);
    });
    xhr.addEventListener("load", () => {
      done();
      resolve({
        status: xhr.status,
        headers: parseHeaders(xhr.getAllResponseHeaders()),
        body: tryJson(xhr.responseText),
      });
    });
    xhr.addEventListener("abort", () => {
      done();
      reject(new CancelledError());
    });
    // A request that fails and one that times out are the same answer: no connection.
    const failed = () => {
      done();
      reject(networkError());
    };
    xhr.addEventListener("error", failed);
    xhr.addEventListener("timeout", failed);
    xhr.send(req.body as XMLHttpRequestBodyInit | undefined);
  });
}

async function fetchRequest(req: ObjectRequest): Promise<ObjectResponse> {
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: { ...req.headers },
      body: req.body as BodyInit | undefined,
      signal: req.signal,
    });
  } catch (e) {
    if (req.signal?.aborted || (e instanceof DOMException && e.name === "AbortError"))
      throw new CancelledError();
    throw networkError(e);
  }
  const out: ObjectResponse = { status: res.status, headers: res.headers };
  if (res.status >= 400) out.body = tryJson(await res.text());
  else if (req.method === "GET") out.bytes = new Uint8Array(await res.arrayBuffer());
  return out;
}

/** The transport for a URL: a registered store for its own origin, the network otherwise. */
export const defaultTransport: ObjectTransport = {
  request(req) {
    if (req.signal?.aborted) return Promise.reject(new CancelledError());
    const store = storeFor(req.url);
    if (store) return store.request(req);
    if (req.method === "PUT" && typeof XMLHttpRequest !== "undefined") return xhrRequest(req);
    return fetchRequest(req);
  },
};

function failure(res: ObjectResponse) {
  return apiErrorFromWire(res.status, res.body, res.headers);
}

export interface UploadProgress {
  sent: number;
  total: number;
}

export interface UploadBytesOptions {
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgress) => void;
  transport?: ObjectTransport;
  /** The size of a part of a resumable upload (default `UPLOAD_CHUNK_BYTES`). */
  chunkBytes?: number;
}

/** `Range: bytes=0-N` of a 308 is N + 1 bytes received; no `Range` is none. */
export function receivedOf(headers: WireHeaders): number {
  const range = headers.get("Range");
  const m = range ? /^bytes=0-(\d+)$/.exec(range.trim()) : null;
  return m ? Number(m[1]) + 1 : 0;
}

/**
 * Sends a file's bytes to a signed upload URL.
 *
 * A file under `RESUMABLE_FROM_BYTES` goes in one PUT. A larger one goes in parts, each a PUT
 * with a `Content-Range` header of the form `bytes <from>-<to>/<size>`; the store answers `308`
 * with `Range: bytes=0-N` while the file is incomplete and `200` or `201` at the last byte. It
 * starts from `ticket.resumeFrom` or, when the ticket has none, from what the store says it
 * already has (a PUT of no bytes whose `Content-Range` is `bytes` then a star, a slash and the
 * size is the question), so a lost connection or a page reload costs the part in flight, not the
 * file. `signal` cancels the part in flight (`CancelledError`); a failed answer is the same
 * `ApiError` as any other (`apiErrorFromWire`: `permission_denied` for an expired URL,
 * `invalid_argument` for a size or type the ticket did not allow).
 */
export async function uploadBytes(
  ticket: UploadTicket,
  file: Blob,
  options: UploadBytesOptions = {},
): Promise<{ sent: number }> {
  const transport = options.transport ?? defaultTransport;
  const total = file.size;
  const report = (sent: number) => options.onProgress?.({ sent: Math.min(sent, total), total });
  const send = (body: Blob, extra: Record<string, string>, onProgress?: (n: number) => void) =>
    transport.request({
      method: "PUT",
      url: ticket.url,
      headers: { ...ticket.headers, ...extra },
      body,
      signal: options.signal,
      onProgress: onProgress ? (sent) => onProgress(sent) : undefined,
    });

  if (total < RESUMABLE_FROM_BYTES) {
    report(0);
    const res = await send(file, {}, report);
    if (res.status >= 400) throw failure(res);
    report(total);
    return { sent: total };
  }

  const chunk = Math.max(1, options.chunkBytes ?? UPLOAD_CHUNK_BYTES);
  let from = ticket.resumeFrom ?? 0;
  if (ticket.resumeFrom === undefined) {
    const asked = await send(new Blob([]), { "Content-Range": `bytes */${total}` });
    if (asked.status === 308) from = receivedOf(asked.headers);
    else if (asked.status === 200 || asked.status === 201) from = total;
    else if (asked.status >= 400 && asked.status !== 404) throw failure(asked);
  }
  report(from);
  let stalls = 0;
  while (from < total) {
    const to = Math.min(from + chunk, total);
    const part = file.slice(from, to);
    const base = from;
    const res = await send(part, { "Content-Range": `bytes ${from}-${to - 1}/${total}` }, (n) =>
      report(base + n),
    );
    if (res.status >= 400) throw failure(res);
    // The store's word is the truth: a 308 says how much it holds (it may hold less than was sent).
    const held = res.status === 308 ? receivedOf(res.headers) : total;
    stalls = held > from ? 0 : stalls + 1;
    if (stalls > 3) throw networkError(new TypeError("the store is not taking the file"));
    from = held;
    report(from);
  }
  return { sent: total };
}

/** Fetches the bytes of a signed download URL as a blob (the app saves it; it never reads a URL). */
export async function fetchDownload(
  download: Pick<FileDownload, "url" | "contentType">,
  options: { signal?: AbortSignal; transport?: ObjectTransport } = {},
): Promise<Blob> {
  const transport = options.transport ?? defaultTransport;
  const res = await transport.request({
    method: "GET",
    url: download.url,
    headers: {},
    signal: options.signal,
  });
  if (res.status >= 400 || !res.bytes) throw failure(res);
  return new Blob([res.bytes as BlobPart], { type: download.contentType });
}
