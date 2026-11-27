// Academorix file contract:
// Purpose: uploads a match video from the browser in parts: parallel, retried, resumable with fresh links under one idempotency key.
// Boundary: framework-free; the bytes go straight to the signed part links, never through our API; slices a Blob, never reads the whole file.
// Runtime: browser, react-native
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

/**
 * Match-video upload engine (phase 5a, ADR 0041): a recorded match is a few GB, sent in parts
 * straight to the private bucket. Framework-free, so it is unit-tested here; `useUploadMatchVideo`
 * (react/video.tsx) binds it to the app's client.
 *
 *   requestMatchUpload (Idempotency-Key)  → parts[{ partNumber, url, sizeBytes }], partSize, expiresAt
 *   PUT each part, 3 at a time            → retried with back-off; progress never goes backwards
 *   a link that expired (403 / 404 / 410) → requestMatchUpload again with the SAME key: the server
 *                                           replays the stored request and signs fresh links for
 *                                           the parts still missing only (`parts` may omit parts
 *                                           it already holds); carry on with those
 *   matchUploaded                         → the analysis starts
 *
 * Resuming after a final failure is the same call again with the same key: whatever the storage
 * already holds is not sent twice. The file is never read whole: parts are `Blob.slice`s.
 */
import { VIDEO_MAX_UPLOAD_BYTES, VIDEO_UPLOAD_MIMES, type Id } from "@academorix/domain";

import { ApiError } from "./errors";
import { putWithProgress, UploadAbortedError, type PutBytes } from "./files";
import type { Idempotent } from "./idempotency";
import type { VideoAnalysisApi, VideoMatchView, VideoUploadStart } from "./video";

/** Parts in flight at once. */
export const VIDEO_UPLOAD_CONCURRENCY = 3;
/** Retries of one part after its first attempt (back-off 1 s, 2 s, 4 s). */
export const VIDEO_UPLOAD_PART_RETRIES = 3;
/** Fresh-link requests one upload may make. */
export const VIDEO_UPLOAD_MAX_RESIGNS = 3;
/** Ask for fresh links when the current ones run out within this many ms. */
export const VIDEO_UPLOAD_RESIGN_MARGIN_MS = 60_000;

/** Why a file is refused before any request. */
export type VideoUploadRefusalReason = "type" | "size" | "empty";

/** A file refused before asking the server; the console maps `reason` to its own wording. */
export class VideoUploadRefusal extends ApiError {
  constructor(
    readonly reason: VideoUploadRefusalReason,
    message: string,
  ) {
    super("invalid_argument", message);
    this.name = "VideoUploadRefusal";
  }
}
export const isVideoUploadRefusal = (e: unknown): e is VideoUploadRefusal =>
  e instanceof VideoUploadRefusal;

const EXT_VIDEO_MIME: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
};

/** The video's MIME type: the browser's, else from the extension (some leave `.mov` blank). */
export function videoMimeOf(file: { name: string; type: string }): string {
  if (file.type) return file.type;
  return EXT_VIDEO_MIME[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? "";
}

/**
 * Client-side check before any request: MP4 / MOV only, not empty, not over
 * `VIDEO_MAX_UPLOAD_BYTES`. Answers the MIME type to send; throws a `VideoUploadRefusal`.
 */
export function checkMatchVideo(file: { name: string; type: string; size: number }): string {
  const mime = videoMimeOf(file);
  if (!(VIDEO_UPLOAD_MIMES as readonly string[]).includes(mime))
    throw new VideoUploadRefusal("type", "Choose an MP4 or MOV video");
  if (!(file.size > 0)) throw new VideoUploadRefusal("empty", "This video is empty");
  if (file.size > VIDEO_MAX_UPLOAD_BYTES)
    throw new VideoUploadRefusal("size", "This video is larger than the upload limit");
  return mime;
}

/** Where the upload stands, for words in the UI (colour is never the only signal). */
export interface VideoUploadStatus {
  partsDone: number;
  partsTotal: number;
  /** A part failed and is waiting to be tried again. */
  retrying: boolean;
  /** Fresh links are being requested. */
  renewing: boolean;
}

export interface MatchUploadInput {
  id: Id<"videoMatch">;
  file: Blob & { name: string; type: string };
  /** One key per file selection: a resume after a failure reuses it. */
  idempotencyKey: string;
  /** 0…1 over the bytes; never decreases. */
  onProgress?: (fraction: number) => void;
  onStatus?: (status: VideoUploadStatus) => void;
  signal?: AbortSignal;
}

export interface MatchUploadOptions {
  put?: PutBytes;
  concurrency?: number;
  retries?: number;
  maxResigns?: number;
  /** Delay before retry number `attempt` (1-based), ms. */
  backoffMs?: (attempt: number) => number;
  /** Test seams. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  resignMarginMs?: number;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadAbortedError());
    const onAbort = () => {
      clearTimeout(t);
      reject(new UploadAbortedError());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** 403 / 404 / 410: the signed link ran out (S3 says 403; the local fake says 404). */
const linkExpired = (e: unknown) => {
  const s = statusOf(e);
  return s === 403 || s === 404 || s === 410;
};
const statusOf = (e: unknown): number | null => {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === "number" && s > 0 ? s : null;
};
/** A 4xx other than a lapsed link (and other than 408 / 429) is final: sending again changes nothing. */
const finalRefusal = (e: unknown) => {
  const s = statusOf(e);
  return s !== null && s >= 400 && s < 500 && s !== 408 && s !== 429 && !linkExpired(e);
};

const asApiError = (e: unknown): Error =>
  e instanceof ApiError
    ? e
    : new ApiError("unavailable", "The upload didn't go through — try again");

/** What the part uploader needs of one upload, whichever record it belongs to. */
export interface PartsUploadInput {
  file: Blob & { name: string; type: string };
  /** 0…1 over the bytes; never decreases. */
  onProgress?: (fraction: number) => void;
  onStatus?: (status: VideoUploadStatus) => void;
  signal?: AbortSignal;
}

/**
 * Send every part of the file that the storage does not hold yet, for any upload that answers a
 * `VideoUploadStart` (a match, a trial session, a skills clip): `request` asks the server for the
 * links and must replay the same stored request when called again (same idempotency key).
 * Resolves when none is left;
 * throws the last error after a part ran out of retries (the other parts in flight are cancelled),
 * `UploadAbortedError` on abort. Safe to call again with the same key to resume.
 */
export async function uploadVideoPartsVia(
  request: () => Promise<VideoUploadStart>,
  input: PartsUploadInput,
  mime: string,
  opts: MatchUploadOptions = {},
): Promise<void> {
  const { file, signal } = input;
  const put = opts.put ?? putWithProgress;
  const concurrency = Math.max(1, opts.concurrency ?? VIDEO_UPLOAD_CONCURRENCY);
  const retries = opts.retries ?? VIDEO_UPLOAD_PART_RETRIES;
  const maxResigns = opts.maxResigns ?? VIDEO_UPLOAD_MAX_RESIGNS;
  const backoff = opts.backoffMs ?? ((attempt: number) => 1000 * 2 ** (attempt - 1));
  const sleep = opts.sleep ?? wait;
  const now = opts.now ?? Date.now;
  const margin = opts.resignMarginMs ?? VIDEO_UPLOAD_RESIGN_MARGIN_MS;
  const aborted = () => {
    if (signal?.aborted) throw new UploadAbortedError();
  };

  aborted();
  const start: VideoUploadStart = await request();
  aborted();

  // Everything the file is made of, known from the parts the server listed (parts it omitted are
  // already stored). `urls` holds the current link of every part still to send.
  const partSize = start.partSize;
  const sizes = new Map<number, number>();
  let urls = new Map<number, string>();
  let expiresAt = Date.parse(start.expiresAt);
  let generation = 0;
  const take = (up: VideoUploadStart) => {
    urls = new Map(up.parts.map((p) => [p.partNumber, p.url]));
    for (const p of up.parts) sizes.set(p.partNumber, p.sizeBytes);
    expiresAt = Date.parse(up.expiresAt);
    generation++;
  };
  take(start);
  const omitted = Math.max(0, file.size - [...sizes.values()].reduce((a, b) => a + b, 0));
  const partsTotal = sizes.size + (partSize > 0 ? Math.ceil(omitted / partSize) : 0);

  // Progress: finished bytes + in-flight fractions, a high-water mark per part so a retry that
  // restarts a part never moves the bar back.
  const done = new Set<number>();
  const mark = new Map<number, number>();
  const storedBefore = omitted;
  const doneBefore = partsTotal - sizes.size;
  let lastFraction = 0;
  let retrying = 0;
  let renewing = false;
  const sendStatus = () =>
    input.onStatus?.({
      partsDone: doneBefore + done.size,
      partsTotal,
      retrying: retrying > 0,
      renewing,
    });
  const sendProgress = () => {
    let bytes = storedBefore;
    for (const [n, f] of mark) bytes += (sizes.get(n) ?? 0) * (done.has(n) ? 1 : f);
    const fraction = Math.min(1, bytes / file.size);
    if (fraction > lastFraction) {
      lastFraction = fraction;
      input.onProgress?.(fraction);
    }
  };
  if (file.size > 0) sendProgress();
  sendStatus();

  const finish = (n: number) => {
    if (done.has(n)) return;
    done.add(n);
    mark.set(n, 1);
    sendProgress();
    sendStatus();
  };

  const inner = new AbortController();
  const onOuterAbort = () => inner.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });
  if (signal?.aborted) inner.abort();

  // One request for fresh links at a time; a part that failed on a link older than the newest
  // generation simply uses the newer one without spending the budget.
  let resigns = 0;
  let inflightResign: Promise<void> | null = null;
  const renew = (seen: number): Promise<boolean> | boolean => {
    if (generation > seen) return true;
    if (inflightResign) return inflightResign.then(() => true);
    if (resigns >= maxResigns) return false;
    resigns++;
    renewing = true;
    sendStatus();
    inflightResign = request()
      .then((up) => take(up))
      .finally(() => {
        renewing = false;
        inflightResign = null;
        sendStatus();
      });
    return inflightResign.then(() => true);
  };

  const sendPart = async (n: number) => {
    let attempt = 0;
    for (;;) {
      if (inner.signal.aborted) throw new UploadAbortedError();
      let seen = generation;
      // Links about to lapse: ask for fresh ones first (only while the budget lasts).
      if (now() >= expiresAt - margin && resigns < maxResigns) {
        await renew(seen);
        seen = generation;
      }
      const url = urls.get(n);
      // Not in the newest answer: the storage already holds it.
      if (!url) return finish(n);
      const size = sizes.get(n)!;
      const startByte = (n - 1) * partSize;
      try {
        await put(url, file.slice(startByte, startByte + size), mime, {
          signal: inner.signal,
          onProgress: (f) => {
            mark.set(n, Math.max(mark.get(n) ?? 0, Math.min(1, f)));
            sendProgress();
          },
        });
        return finish(n);
      } catch (e) {
        if (inner.signal.aborted) throw new UploadAbortedError();
        if (linkExpired(e)) {
          if (await renew(seen)) continue;
          throw asApiError(e);
        }
        if (finalRefusal(e) || attempt >= retries) throw asApiError(e);
        attempt++;
        retrying++;
        sendStatus();
        try {
          await sleep(backoff(attempt), inner.signal);
        } finally {
          retrying--;
          sendStatus();
        }
      }
    }
  };

  const queue = [...sizes.keys()].sort((a, b) => a - b);
  let failure: unknown = null;
  const worker = async () => {
    while (!failure) {
      const n = queue.shift();
      if (n === undefined) return;
      if (done.has(n)) continue;
      try {
        await sendPart(n);
      } catch (e) {
        // The first real failure wins; the rest were cancelled because of it.
        if (!failure) failure = e;
        inner.abort();
        return;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  } finally {
    signal?.removeEventListener("abort", onOuterAbort);
  }
  aborted();
  if (failure) throw failure;
}

/** The match video's parts (see `uploadVideoPartsVia`): refuses a wrong file before any request. */
export async function uploadMatchVideoParts(
  api: Pick<VideoAnalysisApi, "requestMatchUpload">,
  input: MatchUploadInput,
  opts: MatchUploadOptions = {},
): Promise<void> {
  const { file } = input;
  const mime = checkMatchVideo(file);
  return uploadVideoPartsVia(
    () =>
      api.requestMatchUpload({
        idempotencyKey: input.idempotencyKey,
        id: input.id,
        name: file.name,
        mime,
        sizeBytes: file.size,
      }),
    input,
    mime,
    opts,
  );
}

/**
 * The whole upload: refuse a wrong file early, send the parts (resumable with the same key),
 * then tell the server every part is up so the analysis starts.
 */
export async function uploadMatchVideo(
  api: Pick<VideoAnalysisApi, "requestMatchUpload" | "matchUploaded">,
  input: MatchUploadInput,
  opts: MatchUploadOptions = {},
): Promise<VideoMatchView> {
  await uploadMatchVideoParts(api, input, opts);
  if (input.signal?.aborted) throw new UploadAbortedError();
  return api.matchUploaded({
    idempotencyKey: `${input.idempotencyKey}.uploaded`,
    id: input.id,
  } satisfies Idempotent & { id: Id<"videoMatch"> });
}
