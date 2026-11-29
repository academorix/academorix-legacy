import type { ExportFile, ExportReason } from "../contracts/exports";
import type { UploadPurpose, UploadRefusal } from "../contracts/files";
import type { DeliveryChannel, DeliveryRecipient } from "../contracts/deliveries";
import type { ReportFormat } from "../contracts/reports";
import {
  ApiError,
  CancelledError,
  errorToWire,
  networkError,
  type ApiErrorCode,
} from "../core/errors";
import {
  registerFixtureObjectStore,
  type ObjectRequest,
  type ObjectResponse,
  type ObjectTransport,
} from "../core/transfer";
import { sha256Hex } from "../core/sha256";
import type { FixtureRuntime } from "./runtime";

/*
 * What the demo remembers of FILES, EXPORTS and the sends, as one field of the fixture's state
 * (`files`), and the fixture's object store: the bytes themselves. The state holds metadata only
 * (JSON, kept in `localStorage` with the rest of the demo); the bytes of an upload live in the
 * object store's memory for the life of the page, so after a reload a file's record is still there
 * and its bytes are gone (a download then answers 404, and an export is built again on demand).
 * Time is `rt.now()` (milliseconds), so a signed URL, a scan, a job and a delivery move with the
 * clock a test may hand in.
 */

/** Who put a file there: the file is theirs, and nobody else's unless a purpose lets staff read it. */
export type Uploader =
  | { kind: "official"; id: string }
  | { kind: "academy"; key: string }
  | { kind: "portal" }
  | { kind: "system" };

export interface StoredUpload {
  id: string;
  purpose: UploadPurpose;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  tags: string[];
  uploader: Uploader;
  createdAt: number;
  expiresAt: number;
  /** The file this upload became. */
  fileId?: string;
}

export interface StoredFile {
  id: string;
  purpose: UploadPurpose;
  name: string;
  contentType: string;
  size: number;
  sha256: string;
  uploader: Uploader;
  createdAt: number;
  /** When the scan answers. */
  scanAt: number;
  scan: { state: "clean" } | { state: "rejected"; reason: UploadRefusal };
  /** Records that refer to the file (`brand:<authority>`, `appeal:<case>`, ...). */
  attachedTo: string[];
  /** Officials (ids) other than the uploader who may read it: the one who opened a document the server holds. */
  readers?: string[];
  deleted?: true;
}

export type DeliveryPlan = "ok" | "fail_once" | "bounce";

/** A message and what the demo will do with it (`fixture/deliveries.ts`). */
export interface StoredDelivery {
  id: string;
  authorityId: string;
  kind: "report_run" | "requirement_reminder" | "invitation";
  /** The record it belongs to: a run id, a requirement id, an invitation id. */
  subject: string;
  channel: DeliveryChannel;
  to: DeliveryRecipient;
  plan: DeliveryPlan;
  /** Milliseconds when the last attempt was queued; `0` for a sample of the past that has its outcome. */
  attemptAt: number;
  attempts: number;
  /** The outcome of a sample delivery, until it is tried again. */
  sample?: { at: string; state: "sent" | "failed" | "bounced"; reason?: string };
  by: string;
}

export interface StoredRun {
  id: string;
  authorityId: string;
  scheduleId: string;
  reportId: string;
  format: ReportFormat;
  trigger: "schedule" | "now";
  /** Milliseconds, or the sample world's local instant for a run of the past. */
  at: number | string;
  deliveryIds: string[];
}

/** An export job as the demo keeps it: the request and what it will turn into once the time has passed. */
export interface StoredExportJob {
  id: string;
  surface: string;
  format: ReportFormat;
  filters: Record<string, unknown>;
  columns?: string[];
  language: string;
  /** The official who asked (a job is its asker's only), or `academy:<key>` for an academy's own export. */
  by: string;
  /** The academy that asked (`requestOpeningsExport`): the job is that academy's only. */
  academy?: string;
  authorityId: string;
  requestedAt: number;
  cancelledAt?: number;
  outcome:
    | {
        ok: true;
        file: ExportFile;
        suppression: { underFloor: number; hidden: number } | null;
      }
    | { ok: false; reason: ExportReason };
}

export interface FilesState {
  uploads: Record<string, StoredUpload>;
  files: Record<string, StoredFile>;
  exports: Record<string, StoredExportJob>;
  deliveries: Record<string, StoredDelivery>;
  runs: StoredRun[];
  /** One counter for the ids of everything above. */
  seq: number;
}

export const freshFilesState = (): FilesState => ({
  uploads: {},
  files: {},
  exports: {},
  deliveries: {},
  runs: [],
  seq: 0,
});

/** The demo's files state, whole even when it was stored before a field existed. */
export function filesOf(rt: FixtureRuntime): FilesState {
  const stored = rt.state.files as Partial<FilesState> | undefined;
  if (stored) {
    const fresh = freshFilesState();
    for (const key of Object.keys(fresh) as (keyof FilesState)[])
      if (stored[key] === undefined) (stored as Record<string, unknown>)[key] = fresh[key];
    return stored as FilesState;
  }
  rt.state.files = freshFilesState();
  return rt.state.files;
}

export function nextId(rt: FixtureRuntime, prefix: string): string {
  const files = filesOf(rt);
  files.seq += 1;
  return `${prefix}_${files.seq.toString(36).padStart(4, "0")}`;
}

/* ───────────────────────────────── signed URLs ───────────────────────────────── */

export type ObjectKind = "upload" | "file" | "export";

const textBytes = (s: string) => new TextEncoder().encode(s);
const signature = (host: string, kind: string, id: string, exp: number) =>
  sha256Hex(textBytes(`${host}|${kind}|${id}|${exp}`)).slice(0, 24);

/* ─────────────────────────────── the object store ─────────────────────────────── */

interface OpenUpload {
  parts: Uint8Array[];
  received: number;
}

let storeCount = 0;

/**
 * The fixture's object store: the other end of a signed URL. It answers like the real one would
 * (HTTP statuses, `308` with `Range` while a resumable upload is incomplete) and holds bytes in
 * memory. Registered under its host, so `uploadBytes` and `fetchDownload` reach it by the
 * `fixture-object:` scheme without any network.
 */
export class FixtureObjectStore implements ObjectTransport {
  readonly host = `store-${(storeCount += 1)}`;
  private readonly open = new Map<string, OpenUpload>();
  private readonly objects = new Map<string, Uint8Array>();
  /** Links made so far: each link carries its own number, so two presses never give one address. */
  private links = 0;

  constructor(private readonly rt: FixtureRuntime) {
    registerFixtureObjectStore(this.host, this);
  }

  /** A signed URL for an object, working for `seconds` from now. */
  sign(kind: ObjectKind, id: string, seconds: number): { url: string; expiresAt: number } {
    const expiresAt = this.rt.now() + seconds * 1000;
    return {
      url: `fixture-object://${this.host}/${kind}/${id}?exp=${expiresAt}&sig=${signature(this.host, kind, id, expiresAt)}&n=${(this.links += 1)}`,
      expiresAt,
    };
  }

  /** The bytes received so far for an upload (0 when none, or after a reload). */
  receivedOf(uploadId: string): number {
    return this.open.get(uploadId)?.received ?? 0;
  }

  /** The bytes of a stored object, or `null`. */
  bytesOf(id: string): Uint8Array | null {
    return this.objects.get(id) ?? null;
  }

  /** The bytes of a finished upload (not yet a file), or `null` while incomplete. */
  uploaded(uploadId: string): Uint8Array | null {
    const u = this.open.get(uploadId);
    return u ? concat(u.parts) : null;
  }

  put(id: string, bytes: Uint8Array): void {
    this.objects.set(id, bytes);
  }

  remove(id: string): void {
    this.objects.delete(id);
    this.open.delete(id);
  }

  private fail(
    status: number,
    code: ApiErrorCode,
    reason: string,
    message: string,
  ): ObjectResponse {
    return {
      status,
      headers: { get: () => null },
      // The object store's refusals read like the API's: the platform's body, with the reason as its stable code.
      body: errorToWire(new ApiError(code, message, [], reason)).body,
    };
  }

  async request(req: ObjectRequest): Promise<ObjectResponse> {
    if (req.signal?.aborted) throw new CancelledError();
    let url: URL;
    try {
      url = new URL(req.url);
    } catch {
      throw networkError(new TypeError("bad url"));
    }
    const [, kind, id] = url.pathname.split("/") as [string, ObjectKind, string];
    const exp = Number(url.searchParams.get("exp"));
    if (!id || signature(this.host, kind, id, exp) !== url.searchParams.get("sig"))
      return this.fail(403, "permission_denied", "bad_signature", "The link is not valid.");
    if (!(exp > this.rt.now()))
      return this.fail(403, "permission_denied", "expired", "The link has expired.");

    if (req.method === "GET") {
      const bytes = this.objects.get(id);
      if (!bytes) return this.fail(404, "not_found", "no_object", "Not found.");
      return { status: 200, headers: { get: () => null }, bytes };
    }
    if (kind !== "upload") return this.fail(403, "permission_denied", "read_only", "Not allowed.");

    const upload = filesOf(this.rt).uploads[id];
    if (!upload) return this.fail(404, "not_found", "no_upload", "Not found.");
    const type = headerOf(req.headers, "Content-Type");
    if (type !== upload.contentType)
      return this.fail(
        400,
        "invalid_argument",
        "unsupported_type",
        "The type is not the one agreed.",
      );

    const range = headerOf(req.headers, "Content-Range");
    const body = req.body
      ? req.body instanceof Uint8Array
        ? req.body
        : new Uint8Array(await req.body.arrayBuffer())
      : new Uint8Array(0);
    const state = this.open.get(id) ?? { parts: [], received: 0 };
    const incomplete = () => ({
      status: 308,
      headers: {
        get: (n: string) =>
          n.toLowerCase() === "range" && state.received > 0
            ? `bytes=0-${state.received - 1}`
            : null,
      },
    });
    const done = (): ObjectResponse => ({ status: 200, headers: { get: () => null } });

    if (range === null) {
      if (body.length > upload.size)
        return this.fail(400, "invalid_argument", "too_large", "More bytes than were declared.");
      this.open.set(id, { parts: [body], received: body.length });
      req.onProgress?.(body.length, body.length);
      return done();
    }
    const m = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(range);
    if (!m || Number(m[3]) !== upload.size)
      return this.fail(400, "invalid_argument", "bad_range", "The range is not the file's.");
    if (m[1] === undefined) {
      // The question: how much do you have?
      return state.received >= upload.size && state.received > 0 ? done() : incomplete();
    }
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (to - from + 1 !== body.length)
      return this.fail(400, "invalid_argument", "bad_range", "The part is not the size said.");
    if (to >= upload.size)
      return this.fail(400, "invalid_argument", "too_large", "More bytes than were declared.");
    if (from !== state.received) return incomplete(); // out of step: say what is held
    state.parts.push(body);
    state.received += body.length;
    this.open.set(id, state);
    req.onProgress?.(body.length, body.length);
    return state.received >= upload.size ? done() : incomplete();
  }
}

const headerOf = (headers: Readonly<Record<string, string>>, name: string): string | null =>
  Object.entries(headers).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null;

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const stores = new WeakMap<FixtureRuntime, FixtureObjectStore>();

/** The object store of this adapter (made on first use). */
export function objectStoreOf(rt: FixtureRuntime): FixtureObjectStore {
  let store = stores.get(rt);
  if (!store) {
    store = new FixtureObjectStore(rt);
    stores.set(rt, store);
  }
  return store;
}
