import {
  JOURNEY_STEPS,
  JOURNEYS,
  newRun,
  pickDraft,
  reduceRun,
  type JourneyId,
  type OnboardingSurface,
  type RunAction,
  type RunState,
  type SampleSize,
  type StepId,
} from "@academorix/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AcademorixClient } from "../client";
import { endpointKey, type EndpointSpec } from "../endpoint-registry";
import { isApiError, isRetryableError } from "../errors";
import {
  useLoadOnboardingSampleMutation,
  useRemoveOnboardingSampleMutation,
  useStartConnectOnboardingMutation,
  useStartOnboardingRunMutation,
} from "../generated/hooks/onboarding";
import { endpointKeys, endpointSpecs } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import type { Answers, JourneyRunView, OnboardingDraft, OnboardingSummary } from "../onboarding";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Onboarding hooks (spec 045). `useJourney` runs one journey with a dual-written, resumable
 * state (Req 2):
 *
 *   - every answer goes to the Local Cache at once (≤ 200 ms) and to the server debounced
 *     (≤ 2 s); on resume the newer Draft wins (`pickDraft`);
 *   - complete / skip / finish later apply locally first and queue for the server; while the
 *     server can't be reached the journey continues from the cache and the queue drains when
 *     it can (`online`, or the next action);
 *   - the cache is per surface (browser storage on the console, device storage on the app),
 *     injected as a `JourneyCache`, keyed by journey + the member's scope, cleared on sign-out.
 *
 * The step's owner writes (preferences, structure, invites …) are the screen's job and happen
 * before `complete` with `stepWriteKey(runId, step, record)`.
 *
 * Generated (ACA-183): the summary, the funnel and the sample data reads, start / load / remove, the
 * Stripe Connect reads and the OAuth completion, the settings pages the academy steps write and the
 * invoicing entity come from `generated/hooks/onboarding.ts` (`pnpm gen:hooks`; resources
 * "onboardingSummary", "onboardingPosition", "connect", "connectLinks", "scopeSettings" and
 * "businessEntities" in services/endpoints.json, the "onboarding" domain of hooks.config.json). The
 * summary reads sit under their own "onboardingSummary" root, so loading sample data refreshes them
 * without refetching a run; the Connect, settings and entity reads keep the "admin" root they had.
 *
 * Stays here, with its reason:
 *   - `useJourney`: the resumable state machine (device copy, queue, drain); its run read is the
 *     runtime query over a spec of its own (a POST that reads), not a generated hook.
 *   - `useSaveJourneyPosition`: the screen passes the journey along so the cached run is updated
 *     before the request goes out, which the wire input does not carry (generated write, adapted).
 *   - `useStartConnectOAuth`, `useConnectPayoutsCsv`: the server takes no idempotency key for them
 *     (a one-time link; an audited export taken on a press), so they cannot be generated writes.
 */

/**
 * The run read: `startOnboardingRun` is "start or get" (one run per journey), so the journey asks it
 * as a query. A POST that reads has no registry entry of its own; this is its spec.
 */
const runSpec: EndpointSpec = { resource: "onboarding", op: "get", key: ["onboarding", "run"] };

/** The summary and sample keys are the generated ones, so a cache write reaches the read. */
export const onboardingKeys = {
  summary: endpointKeys.onboarding.onboardingSummary(),
  run: (journey: JourneyId) => endpointKey(runSpec, { journey }),
  sample: endpointKeys.onboarding.sampleData(),
};

/** Storage the journey state survives in (sync or async). Values are JSON strings. */
export interface JourneyCache {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  remove(key: string): void | Promise<void>;
}

export const journeyCacheKey = (journey: JourneyId, scope: string) =>
  `academorix.onboarding.${journey}.${scope}`;

/** Sign-out: forget every journey's device copy (the server runs stay). */
export async function clearJourneyCaches(cache: JourneyCache, scope: string): Promise<void> {
  await Promise.all(JOURNEYS.map((j) => cache.remove(journeyCacheKey(j, scope))));
}

type PendingOp =
  | { kind: "complete"; stepId: StepId; answers: Answers; key: string }
  | { kind: "skip"; stepId: StepId; key: string }
  | { kind: "finish_later"; key: string };

interface LocalJourney {
  v: 1;
  /** The last run the server returned (lets the journey continue offline). */
  run: JourneyRunView | null;
  draft: OnboardingDraft | null;
  pending: PendingOp[];
}

const EMPTY_LOCAL: LocalJourney = { v: 1, run: null, draft: null, pending: [] };

function parseLocal(raw: string | null): LocalJourney {
  if (!raw) return EMPTY_LOCAL;
  try {
    const v = JSON.parse(raw) as LocalJourney;
    return v && v.v === 1 ? { ...EMPTY_LOCAL, ...v } : EMPTY_LOCAL;
  } catch {
    return EMPTY_LOCAL;
  }
}

function toState(run: JourneyRunView): RunState {
  return {
    journey: run.journey,
    status: run.status,
    currentStep: run.currentStep,
    completed: run.completed,
    skipped: run.skipped,
    answers: run.answers,
    draft: run.draft,
    deferredAt: run.deferredAt,
  };
}

const toAction = (op: PendingOp): RunAction =>
  op.kind === "complete"
    ? { kind: "complete", stepId: op.stepId, answers: op.answers }
    : op.kind === "skip"
      ? { kind: "skip", stepId: op.stepId }
      : { kind: "finish_later" };

async function send(api: AcademorixClient, runId: string, op: PendingOp): Promise<JourneyRunView> {
  if (op.kind === "complete")
    return api.completeOnboardingStep({
      idempotencyKey: op.key,
      runId,
      stepId: op.stepId,
      answers: op.answers,
    });
  if (op.kind === "skip")
    return api.skipOnboardingStep({ idempotencyKey: op.key, runId, stepId: op.stepId });
  return api.finishOnboardingLater({ idempotencyKey: op.key, runId });
}

export interface JourneyView extends RunState {
  runId: string | null;
  steps: readonly StepId[];
  /** The step last on screen (R10 / S16, `useSaveJourneyPosition`); null when never recorded. */
  lastStep: StepId | null;
}

export interface UseJourney {
  /** Null until the cache (and, when reachable, the server) has answered. */
  run: JourneyView | null;
  /** The server can't be reached: the journey continues from the device copy. */
  offline: boolean;
  /** A refusal from the server (not a connectivity problem), already rolled back. */
  error: string | null;
  /** Answers to prefill a step with: its draft, else its saved answers. */
  answersFor(stepId: StepId): Answers | null;
  setAnswer(stepId: StepId, answers: Answers): void;
  complete(stepId: StepId, answers: Answers): Promise<void>;
  skip(stepId: StepId): Promise<void>;
  finishLater(): Promise<void>;
}

export function useJourney(
  journey: JourneyId,
  opts: {
    surface: OnboardingSurface;
    cache: JourneyCache;
    /** The member's tenant + user, so two accounts on one device never share a copy. */
    scope: string | null;
    enabled?: boolean;
    /** Debounce of the server draft write (≤ 2 s per criterion 2.1). */
    draftDelayMs?: number;
  },
): UseJourney {
  const api = useApi();
  const qc = useQueryClient();
  const { surface, cache, scope } = opts;
  const enabled = (opts.enabled ?? true) && Boolean(scope);
  const key = scope ? journeyCacheKey(journey, scope) : null;
  const delay = opts.draftDelayMs ?? 1200;

  const [local, setLocal] = useState<LocalJourney | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const localRef = useRef<LocalJourney>(EMPTY_LOCAL);
  const inflight = useRef<Promise<void> | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persist = useCallback(
    (next: LocalJourney) => {
      localRef.current = next;
      setLocal(next);
      if (key) void Promise.resolve(cache.set(key, JSON.stringify(next))).catch(() => undefined);
    },
    [cache, key],
  );

  // 1. The device copy first (instant resume, works offline).
  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    void Promise.resolve(cache.get(key))
      .catch(() => null)
      .then((raw) => {
        if (!live) return;
        const v = parseLocal(raw ?? null);
        localRef.current = v;
        setLocal(v);
      });
    return () => {
      live = false;
    };
  }, [cache, key, enabled]);

  // 2. The server copy (start-or-get), then drain anything queued.
  const runQuery = useEndpointQuery(
    runSpec,
    { journey },
    (client) => client.startOnboardingRun({ idempotencyKey: newIdempotencyKey(), journey }),
    {
      enabled: enabled && local !== null,
      retry: (n, e) => n < 1 && isRetryableError(e),
      staleTime: 30_000,
    },
  );

  const drain = useCallback(async (): Promise<void> => {
    try {
      let current = localRef.current;
      let runId = current.run?.id ?? runQuery.data?.id ?? null;
      if (!runId) {
        const started = await api.startOnboardingRun({
          idempotencyKey: newIdempotencyKey(),
          journey,
        });
        runId = started.id;
        current = { ...current, run: started };
        persist(current);
      }
      // A draft newer than the server's goes up first (the other device's stale one loses).
      const d = current.draft;
      if (d && current.run && pickDraft(current.run.draft, d) === d && current.run.draft !== d) {
        const after = await api.saveOnboardingDraft({
          idempotencyKey: newIdempotencyKey(),
          runId,
          ...d,
        });
        current = { ...localRef.current, run: after };
        persist(current);
      }
      while (localRef.current.pending.length) {
        const op = localRef.current.pending[0]!;
        try {
          const after = await send(api, runId, op);
          persist({ ...localRef.current, run: after, pending: localRef.current.pending.slice(1) });
        } catch (e) {
          if (isRetryableError(e)) throw e;
          // Refused (e.g. the step no longer exists): drop it and say so.
          persist({ ...localRef.current, pending: localRef.current.pending.slice(1) });
          setError(isApiError(e) ? e.message : "Something went wrong");
        }
      }
      setOffline(false);
      qc.setQueryData(onboardingKeys.run(journey), localRef.current.run);
      void qc.invalidateQueries({ queryKey: onboardingKeys.summary });
    } catch (e) {
      if (isRetryableError(e)) setOffline(true);
      else setError(isApiError(e) ? e.message : "Something went wrong");
    }
  }, [api, journey, persist, qc, runQuery.data?.id]);

  const flush = useCallback(async (): Promise<void> => {
    // One pass at a time, but never drop a call: an op enqueued while a pass runs (Finish later
    // right after the mount flush) waits for it and then gets its own pass. Returning early here
    // lost Finish later, so the journey kept auto-opening.
    while (inflight.current) await inflight.current;
    const pass = drain();
    inflight.current = pass;
    try {
      await pass;
    } finally {
      if (inflight.current === pass) inflight.current = null;
    }
  }, [drain]);

  useEffect(() => {
    if (!runQuery.data || !local) return;
    if (runQuery.data !== local.run) persist({ ...localRef.current, run: runQuery.data });
    setOffline(false);
    void flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server answer
  }, [runQuery.data]);

  useEffect(() => {
    if (runQuery.error && isRetryableError(runQuery.error)) setOffline(true);
  }, [runQuery.error]);

  // Drain the queue when connectivity returns (browser / RN web both fire `online`).
  useEffect(() => {
    const g = globalThis as unknown as {
      addEventListener?: (type: string, fn: () => void) => void;
      removeEventListener?: (type: string, fn: () => void) => void;
    };
    if (!g.addEventListener) return;
    const on = () => void flush();
    g.addEventListener("online", on);
    return () => g.removeEventListener?.("online", on);
  }, [flush]);

  useEffect(
    () => () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    },
    [],
  );

  const run = useMemo<JourneyView | null>(() => {
    if (!local) return null;
    const base = local.run ?? runQuery.data ?? null;
    if (!base && !offline && runQuery.isLoading) return null;
    // Never reached the server and nothing cached: start from the coded definition (offline).
    let state: RunState = base ? toState(base) : newRun(journey);
    for (const op of local.pending) {
      try {
        state = reduceRun(state, toAction(op));
      } catch {
        /* the server will refuse it too */
      }
    }
    const steps = base?.steps ?? JOURNEY_STEPS[journey];
    return {
      ...state,
      draft: pickDraft(state.draft, local.draft),
      runId: base?.id ?? null,
      steps,
      lastStep: base?.lastStep ?? null,
    };
  }, [local, runQuery.data, runQuery.isLoading, offline, journey]);

  const answersFor = useCallback(
    (stepId: StepId): Answers | null => {
      const d = run?.draft;
      if (d && d.stepId === stepId) return d.answers;
      return run?.answers[stepId] ?? null;
    },
    [run],
  );

  const setAnswer = useCallback(
    (stepId: StepId, answers: Answers) => {
      const draft: OnboardingDraft = {
        stepId,
        answers,
        updatedAt: new Date().toISOString(),
        device: surface,
      };
      persist({ ...localRef.current, draft });
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => {
        const runId = localRef.current.run?.id;
        if (!runId) return;
        api
          .saveOnboardingDraft({ idempotencyKey: newIdempotencyKey(), runId, ...draft })
          .then((after) => {
            persist({ ...localRef.current, run: after });
            setOffline(false);
          })
          .catch((e: unknown) => {
            if (isRetryableError(e)) setOffline(true);
          });
      }, delay);
    },
    [api, delay, persist, surface],
  );

  const enqueue = useCallback(
    async (op: PendingOp) => {
      setError(null);
      const cur = localRef.current;
      const stepId = op.kind === "finish_later" ? null : op.stepId;
      persist({
        ...cur,
        pending: [...cur.pending, op],
        draft: cur.draft && stepId && cur.draft.stepId === stepId ? null : cur.draft,
      });
      if (draftTimer.current && stepId) clearTimeout(draftTimer.current);
      // The member is in the journey (or put it off): gates must not reopen it from a stale read.
      qc.setQueryData<OnboardingSummary>(onboardingKeys.summary, (s) =>
        s ? { ...s, [journey]: s[journey] ? { ...s[journey], autoOpen: false } : null } : s,
      );
      await flush();
    },
    [flush, journey, persist, qc],
  );

  return {
    run,
    offline,
    error,
    answersFor,
    setAnswer,
    complete: (stepId, answers) =>
      enqueue({ kind: "complete", stepId, answers, key: newIdempotencyKey() }),
    skip: (stepId) => enqueue({ kind: "skip", stepId, key: newIdempotencyKey() }),
    finishLater: () => enqueue({ kind: "finish_later", key: newIdempotencyKey() }),
  };
}

// --- summary / start / sample ---------------------------------------------------------------

export {
  useBusinessEntities,
  useCompleteConnectOAuthMutation as useCompleteConnectOAuth,
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useCreateBusinessEntityMutation as useCreateBusinessEntity,
  useOnboardingAnalytics,
  useOnboardingSummary,
  useSampleData,
  useSaveScopeSettingsMutation as useSaveSettingsValues,
  useSettingsValues,
  useUpdateBusinessEntityMutation as useUpdateBusinessEntity,
} from "../generated/hooks/onboarding";

/** Start a journey without opening it (sign-up and invite acceptance call this). */
export const useStartJourney = () => {
  const qc = useQueryClient();
  return useStartOnboardingRunMutation({
    onSuccess: (run) => qc.setQueryData(onboardingKeys.run(run.journey), run),
  });
};

/**
 * Resume (map R10 / S16): record the step on screen. It writes the cached run's `lastStep` at once
 * and never refreshes the run or the summary (its resource has no read), so calling it on every step
 * change cannot start a refetch loop. A failed save is dropped: the next step change records again.
 */
export const useSaveJourneyPosition = () => {
  const qc = useQueryClient();
  return useEndpointMutation(
    endpointSpecs.onboarding.saveOnboardingPosition,
    (api, input: Parameters<AcademorixClient["saveOnboardingPosition"]>[0]) =>
      api.saveOnboardingPosition(input),
    {
      onMutate: (input) => {
        qc.setQueryData<JourneyRunView>(onboardingKeys.run(input.journey), (run) =>
          run && run.id === input.runId && run.status !== "complete"
            ? { ...run, lastStep: input.step }
            : run,
        );
      },
    },
    (input: { journey: JourneyId; runId: string; step: StepId; idempotencyKey?: string }) => ({
      runId: input.runId,
      step: input.step,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    }),
  );
};

export const useLoadSampleData = () => {
  const qc = useQueryClient();
  return useLoadOnboardingSampleMutation({
    onSuccess: (s) => qc.setQueryData(onboardingKeys.sample, s),
  });
};

export const useRemoveSampleData = () => {
  const qc = useQueryClient();
  return useRemoveOnboardingSampleMutation({
    onSuccess: (s) => qc.setQueryData(onboardingKeys.sample, s),
  });
};

// --- Stripe Connect (commerce) for the fees step -------------------------------------------

/**
 * The recent payouts as a CSV (spec 058 E.41). A mutation: every export is audited on the
 * server, so it is taken on a press, never on mount, and never cached.
 */
export const useConnectPayoutsCsv = () => {
  const api = useApi();
  return useMutation({ mutationFn: () => api.connectPayoutsCsv(), gcTime: 0 });
};

/** The hosted onboarding link is a bearer link: cache time zero, never kept once unused (ACA-676). */
export const useStartConnectOnboarding = () => useStartConnectOnboardingMutation({ gcTime: 0 });

/** "I already have a Stripe account": the Stripe OAuth URL to send the owner to (one-time; cache time zero). */
export const useStartConnectOAuth = () => {
  const api = useApi();
  return useMutation({
    gcTime: 0,
    mutationFn: (input: { redirectUri: string }) => api.startConnectOAuth(input),
  });
};
