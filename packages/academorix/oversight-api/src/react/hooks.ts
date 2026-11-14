import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import type { OversightCalls } from "../contracts/api";
import { isRetryableError } from "../core/errors";
import { newIdempotencyKey } from "../core/idempotency";
import { useOversightApi } from "./context";

/*
 * The two helpers every Oversight hook is made from, so the query keys and the idempotency keys
 * of the whole product are built in this one file (ci/scripts/check-query-keys.mjs).
 */

type Call = keyof OversightCalls;
type Arg<K extends Call> = Parameters<OversightCalls[K]>[0];
type Result<K extends Call> = Awaited<ReturnType<OversightCalls[K]>>;

/** The key of a read: `["oversight", <domain root>, <method>, <query>]`. */
export const oversightKey = (root: string, method: string, query?: unknown) =>
  ["oversight", root, method, query ?? null] as const;

const retry = (failures: number, error: unknown) => failures < 2 && isRetryableError(error);

export interface ReadOptions {
  enabled?: boolean;
  /** Keep the last answer on screen while a changed filter loads. */
  keepPrevious?: boolean;
  /** Poll, in milliseconds (the wall's live counters). */
  refetchInterval?: number;
  staleTime?: number;
  /** `0` for records that must never be kept after the screen closes. */
  gcTime?: number;
}

export function useOversightRead<K extends Call>(
  root: string,
  method: K,
  query?: Arg<K>,
  options: ReadOptions = {},
) {
  const api = useOversightApi();
  return useQuery<Result<K>>({
    queryKey: oversightKey(root, method, query),
    queryFn: () => (api[method] as (q?: Arg<K>) => Promise<Result<K>>)(query),
    enabled: options.enabled,
    placeholderData: options.keepPrevious ? keepPreviousData : undefined,
    refetchInterval: options.refetchInterval,
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    retry,
  });
}

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/** Everything under the given domain roots is asked again (`all` asks everything again). */
export function refreshOversight(qc: QueryClient, roots: readonly string[] | "all") {
  if (roots === "all") return qc.invalidateQueries({ queryKey: ["oversight"] });
  return Promise.all(roots.map((r) => qc.invalidateQueries({ queryKey: ["oversight", r] })));
}

/**
 * A write: the idempotency key is added here (one per press; pass your own to retry the same
 * intent), and the reads it changes are asked again when it settles.
 */
export function useOversightWrite<K extends Call>(method: K, refreshes: readonly string[] | "all") {
  const api = useOversightApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, unknown, WithoutKey<Arg<K>>>({
    mutationFn: (input) =>
      (api[method] as unknown as (a: unknown) => Promise<Result<K>>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => refreshOversight(qc, refreshes),
  });
}

/** A write of the demo extension. It changes who is signed in or what was saved: ask everything again. */
export function useDemoWrite<A extends object>(
  run: (input: A & { idempotencyKey: string }) => Promise<void>,
) {
  const qc = useQueryClient();
  return useMutation<void, unknown, A>({
    mutationFn: (input) => run({ ...input, idempotencyKey: newIdempotencyKey() }),
    // Everything on screen belongs to the old official or authority: drop it and ask again now.
    // (`clear` alone would only forget the answers; mounted screens would keep showing them.)
    onSuccess: () => qc.resetQueries(),
  });
}
