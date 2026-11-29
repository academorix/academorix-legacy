import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";

import type { OversightCalls } from "../contracts/api";
import type { ExportJob, RequestExportInput } from "../contracts/exports";
import type { FileDownload } from "../contracts/files";
import { CancelledError, isApiError, isCancelled } from "../core/errors";
import { createIntentKey, type IntentKey } from "../core/idempotency";
import { fetchDownload, type ObjectTransport } from "../core/transfer";
import { useOversightApi } from "./context";
import { failureReason } from "./upload";

/*
 * The export a screen runs: request a job, poll it until it is ready (or failed), download it.
 * Pure steps (`runExport`, `downloadExport`) over a reducer (`exportReducer`), tested without a DOM;
 * `useExportJob` is the thin hook. The poll waits what the job says (`retryAfterSeconds`, the
 * server's `Retry-After`) and never less than a backoff that grows 1 s, 2 s, 4 s up to 10 s, so a
 * slow job is asked about less and less often.
 *
 * Phases: idle, requesting, waiting (queued or running), ready, failed (with the job's reason or
 * the error's), cancelled, expired. A download is a separate step on a ready job.
 */

export type ExportPhase =
  | "idle"
  | "requesting"
  | "waiting"
  | "ready"
  | "failed"
  | "cancelled"
  | "expired";

export interface ExportState {
  phase: ExportPhase;
  job: ExportJob | null;
  reason: string | null;
  error: unknown;
}

export const initialExportState: ExportState = {
  phase: "idle",
  job: null,
  reason: null,
  error: null,
};

export type ExportEvent =
  | { type: "requesting" }
  | { type: "job"; job: ExportJob }
  | { type: "failed"; error: unknown }
  | { type: "cancelled" }
  | { type: "reset" };

export function exportReducer(state: ExportState, event: ExportEvent): ExportState {
  switch (event.type) {
    case "requesting":
      return { ...initialExportState, phase: "requesting" };
    case "job": {
      const { job } = event;
      const phase: ExportPhase =
        job.state === "queued" || job.state === "running" ? "waiting" : job.state;
      return {
        phase,
        job,
        reason: phase === "failed" ? (job.reason ?? "failed") : null,
        error: null,
      };
    }
    case "failed":
      return { ...state, phase: "failed", reason: failureReason(event.error), error: event.error };
    case "cancelled":
      return { ...state, phase: "cancelled" };
    case "reset":
      return initialExportState;
  }
}

/** The wait before asking again: the server's hint, at least the backoff (1 s, 2 s, 4 s ... 10 s). */
export function pollDelayMs(attempt: number, retryAfterSeconds?: number): number {
  const backoff = Math.min(10_000, 1000 * 2 ** Math.max(0, attempt));
  return Math.max(backoff, (retryAfterSeconds ?? 0) * 1000);
}

export type ExportApi = Pick<
  OversightCalls,
  "requestExport" | "requestOpeningsExport" | "getExport" | "createExportDownload" | "cancelExport"
>;

/**
 * Who asks: an official (`requestExport`) or the academy for its own log of openings
 * (`requestOpeningsExport`, the academy's session; `filters.linkId` names the link). Polling, the
 * download and the cancel are the same calls for both.
 */
export type ExportSource = "official" | "academy";

/** The request call of a source, as `runExport` makes it. */
export const requestOf =
  (api: ExportApi, source: ExportSource) =>
  (
    input: Omit<RequestExportInput, "idempotencyKey">,
    key: string,
    options: { signal?: AbortSignal },
  ): Promise<ExportJob> => {
    if (source === "official") return api.requestExport({ ...input, idempotencyKey: key }, options);
    const linkId = input.filters?.["linkId"];
    return api.requestOpeningsExport(
      {
        format: input.format,
        ...(typeof linkId === "string" ? { linkId } : {}),
        idempotencyKey: key,
      },
      options,
    );
  };

export interface ExportRun {
  /** The request call (default: an official's `requestExport`). */
  request?: ReturnType<typeof requestOf>;
  dispatch: (event: ExportEvent) => void;
  signal?: AbortSignal;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** The most times the job is asked about (default 120). */
  maxPolls?: number;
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
 * Requests an export and polls it until it is no longer queued or running. Resolves with the job
 * in its last state (`ready`, `failed`, `cancelled` or `expired`); rejects with the error that
 * stopped it (`CancelledError` for a cancel by the caller's signal, the `ApiError` of a refused
 * request). Running it again with the same `intent` replays the request, so a retry never makes a
 * second job.
 */
export async function runExport(
  api: ExportApi,
  input: Omit<RequestExportInput, "idempotencyKey">,
  intent: IntentKey,
  run: ExportRun,
): Promise<ExportJob> {
  const { dispatch, signal } = run;
  const wait = run.wait ?? timer;
  try {
    dispatch({ type: "requesting" });
    const request = run.request ?? requestOf(api, "official");
    let job = await request(input, intent.key, { signal });
    dispatch({ type: "job", job });
    for (let attempt = 0; job.state === "queued" || job.state === "running"; attempt += 1) {
      if (attempt >= (run.maxPolls ?? 120))
        throw Object.assign(new Error("The export is taking too long."), {
          reason: "poll_timeout",
        });
      await wait(pollDelayMs(attempt, job.retryAfterSeconds), signal);
      job = await api.getExport({ exportId: job.exportId }, { signal });
      dispatch({ type: "job", job });
    }
    return job;
  } catch (error) {
    dispatch(isCancelled(error) ? { type: "cancelled" } : { type: "failed", error });
    throw error;
  }
}

/** A ready job's file: a signed link (a new intent each time) and its bytes. */
export async function downloadExport(
  api: Pick<ExportApi, "createExportDownload">,
  job: ExportJob,
  options: { signal?: AbortSignal; transport?: ObjectTransport; intent?: IntentKey } = {},
): Promise<{ blob: Blob; download: FileDownload }> {
  const intent = options.intent ?? createIntentKey();
  const download = await api.createExportDownload(
    { exportId: job.exportId, idempotencyKey: intent.key },
    { signal: options.signal },
  );
  const blob = await fetchDownload(download, {
    signal: options.signal,
    transport: options.transport,
  });
  return { blob, download };
}

export interface ExportJobHook {
  state: ExportState;
  /** Requests the export and polls it. Resolves with the final job. */
  start: (input: Omit<RequestExportInput, "idempotencyKey">) => Promise<ExportJob>;
  /** Stops waiting (the job goes on) or, with `cancelJob`, asks the server to stop the job too. */
  cancel: (cancelJob?: boolean) => Promise<void>;
  /** The ready file's bytes and name; the screen saves them. */
  download: () => Promise<{ blob: Blob; download: FileDownload }>;
  /** Asks the same request again under the same intent (a retry never makes a second job). */
  retry: () => Promise<ExportJob>;
  reset: () => void;
}

export function useExportJob(source: ExportSource = "official"): ExportJobHook {
  const api = useOversightApi();
  const [state, dispatch] = useReducer(exportReducer, initialExportState);
  const intent = useRef<IntentKey | null>(null);
  const last = useRef<Omit<RequestExportInput, "idempotencyKey"> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const current = useRef(0);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  useEffect(() => () => controller.current?.abort(), []);

  const start = useCallback(
    (input: Omit<RequestExportInput, "idempotencyKey">) => {
      controller.current?.abort();
      const c = new AbortController();
      controller.current = c;
      const id = (current.current += 1);
      intent.current ??= createIntentKey();
      last.current = input;
      return runExport(api, input, intent.current, {
        request: requestOf(api, source),
        dispatch: (e) => {
          if (id === current.current) dispatch(e);
        },
        signal: c.signal,
      }).then((job) => {
        // The intent is done once the server has the job; the next export is another intent.
        intent.current?.renew();
        return job;
      });
    },
    [api, source],
  );

  return {
    state,
    start,
    retry: useCallback(
      () => (last.current ? start(last.current) : Promise.reject(new Error("nothing to retry"))),
      [start],
    ),
    cancel: useCallback(
      async (cancelJob = false) => {
        controller.current?.abort();
        const job = stateRef.current.job;
        if (cancelJob && job && (job.state === "queued" || job.state === "running")) {
          try {
            dispatch({
              type: "job",
              job: await api.cancelExport({
                exportId: job.exportId,
                idempotencyKey: createIntentKey().key,
              }),
            });
          } catch (error) {
            dispatch({ type: "failed", error });
          }
        }
      },
      [api],
    ),
    download: useCallback(() => {
      const job = stateRef.current.job;
      if (!job || job.state !== "ready")
        return Promise.reject(new Error("the export is not ready"));
      return downloadExport(api, job);
    }, [api]),
    reset: useCallback(() => {
      controller.current?.abort();
      current.current += 1;
      intent.current = null;
      last.current = null;
      dispatch({ type: "reset" });
    }, []),
  };
}

/** Whether an error is the server's `expired` (a link or a file past its time). */
export const isExpired = (error: unknown) => isApiError(error) && error.reason === "expired";
