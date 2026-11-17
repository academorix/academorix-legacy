import { useCallback, useEffect, useReducer, useRef } from "react";

import type { OversightCalls } from "../contracts/api";
import type { FileRef, UploadPurpose } from "../contracts/files";
import { ApiError, CancelledError, isApiError, isCancelled } from "../core/errors";
import { createIntentKey, type IntentKey } from "../core/idempotency";
import { sha256OfBlob } from "../core/sha256";
import { uploadBytes, type ObjectTransport } from "../core/transfer";
import { useOversightApi } from "./context";

/*
 * The upload a screen runs for one file: hash it, ask for a signed ticket, send the bytes (with
 * progress, resumable, cancellable), complete it, wait for the scan. The steps are a pure
 * function (`runUpload`) over a reducer (`uploadReducer`), so they are tested without a DOM;
 * `useOversightUpload` is the thin hook over them.
 *
 * Phases: idle, hashing, creating, uploading (with progress), completing, scanning, then done,
 * failed (with a reason) or cancelled. A rejected scan is `failed` with the scan's reason
 * (`photo_refused`, `unsafe_content`, `malware_found`) and keeps the `FileRef`.
 */

export type UploadPhase =
  | "idle"
  | "hashing"
  | "creating"
  | "uploading"
  | "completing"
  | "scanning"
  | "done"
  | "failed"
  | "cancelled";

export interface UploadState {
  phase: UploadPhase;
  /** Bytes sent so far and in all, while uploading (and after). */
  progress: { sent: number; total: number } | null;
  /** The file once it exists (`done`, or `failed` by the scan). */
  file: FileRef | null;
  /** Why it failed: the error's `reason` or `code`, or the scan's reason. */
  reason: string | null;
  error: unknown;
  fileName: string | null;
}

export const initialUploadState: UploadState = {
  phase: "idle",
  progress: null,
  file: null,
  reason: null,
  error: null,
  fileName: null,
};

export type UploadEvent =
  | { type: "start"; fileName: string; total: number }
  | { type: "creating" }
  | { type: "uploading" }
  | { type: "progress"; sent: number; total: number }
  | { type: "completing" }
  | { type: "scanning"; file: FileRef }
  | { type: "done"; file: FileRef }
  | { type: "rejected"; file: FileRef }
  | { type: "failed"; error: unknown }
  | { type: "cancelled" }
  | { type: "reset" };

/** What a failure is called: an `ApiError`'s reason, else its code, else `unknown`. */
export const failureReason = (error: unknown): string =>
  isApiError(error) ? (error.reason ?? error.code) : "unknown";

export function uploadReducer(state: UploadState, event: UploadEvent): UploadState {
  switch (event.type) {
    case "start":
      return {
        ...initialUploadState,
        phase: "hashing",
        fileName: event.fileName,
        progress: { sent: 0, total: event.total },
      };
    case "creating":
      return { ...state, phase: "creating" };
    case "uploading":
      return { ...state, phase: "uploading" };
    case "progress":
      // Progress only moves forward while uploading (a late event never rewinds a finished one).
      if (state.phase !== "uploading") return state;
      return {
        ...state,
        progress: {
          sent: Math.max(state.progress?.sent ?? 0, event.sent),
          total: event.total,
        },
      };
    case "completing":
      return { ...state, phase: "completing" };
    case "scanning":
      return { ...state, phase: "scanning", file: event.file };
    case "done":
      return {
        ...state,
        phase: "done",
        file: event.file,
        progress: state.progress && { ...state.progress, sent: state.progress.total },
      };
    case "rejected":
      return {
        ...state,
        phase: "failed",
        file: event.file,
        reason: event.file.reason ?? "rejected",
        error: null,
      };
    case "failed":
      return { ...state, phase: "failed", reason: failureReason(event.error), error: event.error };
    case "cancelled":
      return { ...state, phase: "cancelled" };
    case "reset":
      return initialUploadState;
  }
}

/** The part of the API an upload uses. */
export type UploadApi = Pick<OversightCalls, "createUpload" | "completeUpload" | "getFile">;

export interface UploadInput {
  purpose: UploadPurpose;
  file: Blob;
  /** Defaults to the file's own name (a `File`). */
  fileName?: string;
  /** Defaults to the file's own type. */
  contentType?: string;
  /** What the device's own check says the picture shows (`"person"`): a facility photo tagged so is refused. */
  tags?: readonly string[];
  /** The intent: one key per file the person chose. Its renewal is the caller's. */
  intent: IntentKey;
}

export interface UploadRun {
  dispatch: (event: UploadEvent) => void;
  signal?: AbortSignal;
  transport?: ObjectTransport;
  /** Waits between two asks of the scan (default: a timer). Tests pass their own. */
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** How often the scan is asked, and for how long (default every 1 s, up to 60 times). */
  pollMs?: number;
  maxPolls?: number;
  chunkBytes?: number;
  hash?: (file: Blob) => Promise<string>;
}

const timer = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(id);
        reject(new CancelledError());
      },
      { once: true },
    );
  });

/**
 * Runs an upload to its end. Resolves with the clean `FileRef`; rejects with the error that
 * stopped it (`CancelledError` for a cancel, the `ApiError` otherwise, an `ApiError` of reason
 * `rejected_by_scan` carrying the refused file's reason for a scan that refused). Every step is
 * reported to `dispatch`. Running it again with the same intent resumes: the ticket replays, and
 * a large file continues from what the store holds.
 */
export async function runUpload(
  api: UploadApi,
  input: UploadInput,
  run: UploadRun,
): Promise<FileRef> {
  const { dispatch, signal } = run;
  const fileName = input.fileName ?? (input.file as File).name ?? "file";
  const contentType = input.contentType ?? (input.file.type || "application/octet-stream");
  try {
    dispatch({ type: "start", fileName, total: input.file.size });
    const sha256 = await (run.hash ?? sha256OfBlob)(input.file);
    if (signal?.aborted) throw new CancelledError();
    dispatch({ type: "creating" });
    const ticket = await api.createUpload(
      {
        purpose: input.purpose,
        fileName,
        contentType,
        size: input.file.size,
        sha256,
        ...(input.tags ? { tags: input.tags } : {}),
        idempotencyKey: input.intent.key,
      },
      { signal },
    );
    dispatch({ type: "uploading" });
    await uploadBytes(ticket, input.file, {
      signal,
      transport: run.transport,
      chunkBytes: run.chunkBytes,
      onProgress: ({ sent, total }) => dispatch({ type: "progress", sent, total }),
    });
    dispatch({ type: "completing" });
    let file = await api.completeUpload(
      { uploadId: ticket.uploadId, idempotencyKey: `${input.intent.key}:complete` },
      { signal },
    );
    const wait = run.wait ?? timer;
    for (let polls = 0; file.scanState === "pending"; polls += 1) {
      dispatch({ type: "scanning", file });
      if (polls >= (run.maxPolls ?? 60))
        throw new ApiError("unavailable", "The check is taking too long.", [], "scan_timeout");
      await wait(run.pollMs ?? 1000, signal);
      file = await api.getFile({ fileId: file.fileId }, { signal });
    }
    if (file.scanState === "rejected") {
      dispatch({ type: "rejected", file });
      throw new ApiError(
        "failed_precondition",
        "The file was refused.",
        [],
        file.reason ?? "rejected_by_scan",
      );
    }
    dispatch({ type: "done", file });
    return file;
  } catch (error) {
    if (isCancelled(error)) dispatch({ type: "cancelled" });
    else if (!(isApiError(error) && error.code === "failed_precondition" && isRefusal(error)))
      dispatch({ type: "failed", error });
    throw error;
  }
}

const isRefusal = (error: ApiError) =>
  ["photo_refused", "unsafe_content", "malware_found", "rejected_by_scan"].includes(
    error.reason ?? "",
  );

export interface OversightUpload {
  state: UploadState;
  /** Starts the upload of a file. Resolves with the file, rejects as `runUpload` does (the state shows it). */
  start: (
    file: Blob,
    options?: Partial<Omit<UploadInput, "file" | "purpose" | "intent">>,
  ) => Promise<FileRef>;
  /** Cancels the part in flight (state `cancelled`; nothing is lost: `retry()` carries on). */
  cancel: () => void;
  /** Sends the same file again under the same intent: the ticket replays and the bytes resume. */
  retry: () => Promise<FileRef>;
  /** Forgets the file and the state, ready for another. */
  reset: () => void;
}

/**
 * The hook of one upload slot (a logo, a photo, a document): `start(file)`, then read `state` for
 * the phase and the progress; `cancel()`, `retry()` and `reset()` are the buttons of its row.
 * The intent key is made once per file and renewed when the file is done or the slot is reset;
 * after an expired link the retry takes a new intent (the server answers the same upload with
 * where it stopped).
 */
export function useOversightUpload(purpose: UploadPurpose): OversightUpload {
  const api = useOversightApi();
  const [state, dispatch] = useReducer(uploadReducer, initialUploadState);
  const intent = useRef<IntentKey | null>(null);
  const last = useRef<{ file: Blob; options?: Parameters<OversightUpload["start"]>[1] } | null>(
    null,
  );
  const controller = useRef<AbortController | null>(null);
  // A run that was replaced or reset no longer reports: its late "cancelled" must not show.
  const current = useRef(0);
  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    (file: Blob, options?: Parameters<OversightUpload["start"]>[1]) => {
      controller.current?.abort();
      const c = new AbortController();
      controller.current = c;
      const id = (current.current += 1);
      const report = (event: UploadEvent) => {
        if (id === current.current) dispatch(event);
      };
      intent.current ??= createIntentKey();
      last.current = { file, options };
      return runUpload(
        api,
        { purpose, file, intent: intent.current, ...options },
        { dispatch: report, signal: c.signal },
      ).then(
        (done) => {
          intent.current?.renew();
          return done;
        },
        (error: unknown) => {
          if (isApiError(error) && error.reason === "expired") intent.current?.renew();
          throw error;
        },
      );
    },
    [api, purpose],
  );

  return {
    state,
    start: run,
    cancel: useCallback(() => controller.current?.abort(), []),
    retry: useCallback(() => {
      if (!last.current) return Promise.reject(new Error("nothing to retry"));
      return run(last.current.file, last.current.options);
    }, [run]),
    reset: useCallback(() => {
      controller.current?.abort();
      current.current += 1;
      intent.current = null;
      last.current = null;
      dispatch({ type: "reset" });
    }, []),
  };
}
