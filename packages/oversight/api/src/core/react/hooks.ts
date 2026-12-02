import { useCallback, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type MutateOptions,
  type QueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";

import type { CallOptions, OversightCalls } from "../../contracts/api";
import type { Page } from "../../contracts/common";
import { isCancelled, isRetryableError } from "../errors";
import { createIntentKey, newIdempotencyKey, type IntentKey } from "../idempotency";
import {
  createWithheld,
  deliverWithheld,
  isWithheldCall,
  settleWithheld,
  type Withheld,
} from "../withheld";
import { useOversightApi } from "./context";

/*
 * The helpers every Oversight hook is made from, so the query keys and the idempotency keys of the
 * whole product are built in this one file (packages/academorix/cli/src/core/scripts/check/check-query-keys.script.mjs).
 */

type Call = keyof OversightCalls;
type Arg<K extends Call> = Parameters<OversightCalls[K]>[0];
type Result<K extends Call> = Awaited<ReturnType<OversightCalls[K]>>;
type Run<R> = (input: unknown, options?: CallOptions) => Promise<R>;

/**
 * One call of the API by name, typed by its method. The call set is a union of functions, which
 * TypeScript cannot call with a generic key, so this is the one place the three hooks below
 * read it as `Run`; the callers' own types (`Arg`, `Result`) carry the contract.
 */
const runOf = <K extends Call>(api: OversightCalls, method: K): Run<Result<K>> =>
  api[method] as unknown as Run<Result<K>>;

/** The key of a read: `["oversight", <domain root>, <method>, <query>]`. */
export const oversightKey = (root: string, method: string, query?: unknown) =>
  ["oversight", root, method, query ?? null] as const;

/** A cancelled call is never retried; a network hiccup or an unavailable server is, twice. */
/** The key of an infinite list: the key of its one-page read plus `"pages"` (they never share data). */
export const oversightPagesKey = (root: string, method: string, query?: unknown) =>
  [...oversightKey(root, method, query), "pages"] as const;

const retry = (failures: number, error: unknown) =>
  !isCancelled(error) && failures < 2 && isRetryableError(error);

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

/** The react-query options of a read, kept apart from the hook so they can run without React. */
export function oversightReadOptions<K extends Call>(
  api: OversightCalls,
  root: string,
  method: K,
  query?: Arg<K>,
  options: ReadOptions = {},
) {
  return {
    queryKey: oversightKey(root, method, query),
    // react-query's signal fires when the screen leaves or the query is cancelled: the call stops.
    queryFn: ({ signal }: { signal: AbortSignal }) => runOf(api, method)(query, { signal }),
    enabled: options.enabled,
    placeholderData: options.keepPrevious ? keepPreviousData : undefined,
    refetchInterval: options.refetchInterval,
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    retry,
  };
}

export function useOversightRead<K extends Call>(
  root: string,
  method: K,
  query?: Arg<K>,
  options: ReadOptions = {},
) {
  const api = useOversightApi();
  return useQuery<Result<K>>(oversightReadOptions(api, root, method, query, options));
}

/* ---- Cursor paging ------------------------------------------------------------------------- */

/** The calls that answer a cursor page: an input that takes `cursor` and a result with `items`. */
export type PagedCall = {
  [K in Call]: Result<K> extends Page<unknown>
    ? NonNullable<Arg<K>> extends { cursor?: string }
      ? K
      : never
    : never;
}[Call];

/** The row type of a paged call. */
export type PagedItem<K extends PagedCall> = Result<K> extends Page<infer T> ? T : never;

/** The input of a paged call without its cursor (the hook owns the cursor). */
export type PagedInput<K extends PagedCall> = Omit<NonNullable<Arg<K>>, "cursor">;

/** The react-query options of an infinite list: the cursor of the last page asks for the next. */
export function oversightInfiniteOptions<K extends PagedCall>(
  api: OversightCalls,
  root: string,
  method: K,
  input?: PagedInput<K>,
  options: ReadOptions = {},
) {
  return {
    // The cursor is not part of the key: every page of one list belongs to one query.
    queryKey: oversightPagesKey(root, method, input),
    queryFn: ({ pageParam, signal }: { pageParam: string | undefined; signal: AbortSignal }) =>
      runOf(api, method)(pageParam === undefined ? input : { ...input, cursor: pageParam }, {
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Result<K>) => (last as Page<unknown>).nextCursor,
    enabled: options.enabled,
    placeholderData: options.keepPrevious ? keepPreviousData : undefined,
    refetchInterval: options.refetchInterval,
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    retry,
  };
}

/**
 * Every page of a list the server pages with a cursor, as one query: `fetchNextPage()` asks for
 * the next page, `hasNextPage` is false on the last one, `flattenPages(data)` is the rows so far.
 * Pass the same input as the one-page read minus `cursor`.
 */
export function useOversightInfiniteList<K extends PagedCall>(
  root: string,
  method: K,
  input?: PagedInput<K>,
  options: ReadOptions = {},
) {
  const api = useOversightApi();
  return useInfiniteQuery(oversightInfiniteOptions(api, root, method, input, options));
}

/** The rows of every page loaded so far, in order. */
export function flattenPages<T>(
  data: InfiniteData<{ items: readonly T[] }> | undefined,
): readonly T[] {
  return data ? data.pages.flatMap((p) => p.items) : [];
}

/* ---- Writes -------------------------------------------------------------------------------- */

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/** Everything under the given domain roots is asked again (`all` asks everything again). */
export function refreshOversight(qc: QueryClient, roots: readonly string[] | "all") {
  if (roots === "all") return qc.invalidateQueries({ queryKey: ["oversight"] });
  return Promise.all(roots.map((r) => qc.invalidateQueries({ queryKey: ["oversight", r] })));
}

/**
 * The key of one form intent: a string you keep, or the handle of `useIntentKey()`, which the
 * write renews itself after a success and when `reset()` is called.
 */
export type IntentKeySource = string | IntentKey;

export interface WriteOptions {
  intentKey?: IntentKeySource;
  /**
   * The answer holds a named record, a secret or a signed link: it is kept out of the mutation
   * cache (`gcTime: 0`, the cache is given nothing). The default follows the call (`WITHHELD_CALLS`).
   */
  withhold?: boolean;
}

/** What `mutate` takes after the input, besides react-query's own callbacks. */
export type WriteCallOptions<K extends Call> = MutateOptions<
  Result<K>,
  unknown,
  WithoutKey<Arg<K>>,
  unknown
> &
  WriteOptions &
  CallOptions;

export interface WriteExtras {
  signal?: AbortSignal;
  intentKey?: IntentKeySource;
}

// What was given to one `mutate` call besides its input, found again by the copy of the input
// that react-query hands to the mutation function (so `variables` stays the input).
const extrasOf = new WeakMap<object, WriteExtras>();

/**
 * A copy of the input that carries the call's signal and intent key to the mutation function. A
 * copy per call, so two quick calls with one input object keep their own signal and key.
 */
export function withWriteExtras<I extends object>(input: I, extras?: WriteExtras): I {
  const copy = { ...input };
  if (extras?.signal || extras?.intentKey) extrasOf.set(copy, extras);
  return copy;
}

const keyOf = (source: IntentKeySource) => (typeof source === "string" ? source : source.key);

/**
 * The react-query options of a write. The key of the attempt is, in order: `idempotencyKey` in the
 * input, the call's `intentKey`, the hook's `intentKey`, else a new key (one per press).
 */
export function oversightWriteOptions<K extends Call>(
  api: OversightCalls,
  method: K,
  hookIntent: IntentKeySource | undefined,
) {
  return {
    mutationFn: async (input: WithoutKey<Arg<K>>): Promise<Result<K>> => {
      const extras = extrasOf.get(input as object);
      const intent = extras?.intentKey ?? hookIntent;
      const given = (input as { idempotencyKey?: string }).idempotencyKey;
      const idempotencyKey = given ?? (intent ? keyOf(intent) : newIdempotencyKey());
      const result = await runOf(api, method)(
        { ...input, idempotencyKey },
        extras?.signal ? { signal: extras.signal } : undefined,
      );
      // The intent is done: the next form of this kind is a new intent with its own key.
      if (typeof intent === "object") intent.renew();
      return result;
    },
  };
}

export type OversightWrite<K extends Call> = Omit<
  UseMutationResult<Result<K>, unknown, WithoutKey<Arg<K>>>,
  "mutate" | "mutateAsync"
> & {
  mutate: (input: WithoutKey<Arg<K>>, options?: WriteCallOptions<K>) => void;
  mutateAsync: (input: WithoutKey<Arg<K>>, options?: WriteCallOptions<K>) => Promise<Result<K>>;
};

/**
 * The react-query options of a write whose answer must not be cached: the answer is parked in
 * `parked` (see `core/withheld.ts`), the cache is given `undefined` and no time to keep it.
 */
export function oversightWithheldWriteOptions<K extends Call>(
  api: OversightCalls,
  method: K,
  hookIntent: IntentKeySource | undefined,
  parked: Withheld<Result<K>>,
  keep?: (answer: Result<K>) => void,
) {
  const base = oversightWriteOptions(api, method, hookIntent);
  return { mutationFn: parked.withhold(base.mutationFn, keep), gcTime: 0 };
}

/**
 * A write: the idempotency key is added here, and the reads it changes are asked again when it
 * settles. Without an `intentKey` every `mutate` call is a new intent with a new key (a second
 * press does it again). A form passes the key of its intent (`useIntentKey()`), so a retry after a
 * failure the user could not see replays the first attempt instead of doing it twice.
 * `mutate(input, { signal })` cancels the call; a cancelled write has not committed.
 *
 * A call whose answer holds a named record, a secret or a signed link (`WITHHELD_CALLS`) never
 * puts it in the mutation cache: the answer reaches the screen through `mutate`'s callbacks, the
 * promise of `mutateAsync` and `data`, which is this hook's own state and goes with `reset()` and
 * with the screen.
 */
export function useOversightWrite<K extends Call>(
  method: K,
  refreshes: readonly string[] | "all",
  options: WriteOptions = {},
): OversightWrite<K> {
  const api = useOversightApi();
  const qc = useQueryClient();
  const withheld = options.withhold ?? isWithheldCall(method);
  const [parked] = useState(() => createWithheld<Result<K>>());
  const [held, setHeld] = useState<Result<K> | undefined>(undefined);
  const m = useMutation<Result<K> | undefined, unknown, WithoutKey<Arg<K>>>({
    ...(withheld
      ? oversightWithheldWriteOptions(api, method, options.intentKey, parked, setHeld)
      : oversightWriteOptions(api, method, options.intentKey)),
    onSettled: () => refreshOversight(qc, refreshes),
  });
  const { mutate: run, mutateAsync: runAsync, reset: resetMutation } = m;
  const mutate = useCallback(
    (input: WithoutKey<Arg<K>>, call?: WriteCallOptions<K>) => {
      const { signal, intentKey, ...callbacks } = call ?? {};
      const copy = withWriteExtras(input, { signal, intentKey });
      run(
        copy,
        withheld ? deliverWithheld(parked, copy, callbacks as never) : (callbacks as never),
      );
    },
    [run, withheld, parked],
  );
  const mutateAsync = useCallback(
    (input: WithoutKey<Arg<K>>, call?: WriteCallOptions<K>) => {
      const { signal, intentKey, ...callbacks } = call ?? {};
      const copy = withWriteExtras(input, { signal, intentKey });
      if (withheld) return settleWithheld(parked, copy, runAsync(copy), callbacks as never);
      return runAsync(copy, callbacks as never) as Promise<Result<K>>;
    },
    [runAsync, withheld, parked],
  );
  const reset = useCallback(() => {
    // The user starts over: the old intent is finished, so its handle gets a new key.
    if (typeof options.intentKey === "object") options.intentKey.renew();
    setHeld(undefined);
    resetMutation();
  }, [resetMutation, options.intentKey]);
  return {
    ...m,
    ...(withheld ? { data: held } : {}),
    mutate,
    mutateAsync,
    reset,
  } as OversightWrite<K>;
}

/**
 * The idempotency key of one form intent: new when the form mounts (a sheet that mounts on open),
 * kept across every attempt, renewed after a success (`useOversightWrite` does it when given the
 * handle) and by `renew()` when the intent is dropped (cancel, close).
 */
export function useIntentKey(): IntentKey {
  return useState(createIntentKey)[0];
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
