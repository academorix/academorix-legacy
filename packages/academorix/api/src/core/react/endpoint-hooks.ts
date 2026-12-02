import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type NetworkMode,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { AcademorixClient } from "../client";
import {
  cacheOptions,
  endpointKey,
  infiniteKey,
  invalidationKeys,
  pageParams,
  withIdempotencyKey,
  type EndpointSpec,
} from "../endpoint-registry";
import type { Realtime } from "../http/realtime";
import { useRealtime } from "./collaboration";
import { useApi } from "./api-context";

/*
 * The runtime half of the generator rules (14.3): generated hooks are one call into these, so a
 * rule lives here once instead of in every domain file.
 *
 *   useEndpointQuery(spec, params, call)       `[resource, op, params]` key; `specialCategory` → gcTime 0
 *   useEndpointInfiniteQuery(spec, params, call)  cursor list, page by page (`nextCursor`, limit ≤ 100)
 *   useEndpointMutation(spec, call)            idempotency key added here; declared invalidations
 *   useEndpointStream(spec, params, open)      latest event over the realtime connection, or null
 *
 * Tenant and scope are never in `params`: `validateRegistry()` rejects them before generation.
 */

export interface EndpointQueryOptions<O = unknown, S = O> {
  enabled?: boolean;
  /** Keep the last result on screen while the next `params` load (paged and filtered lists). */
  keepPrevious?: boolean;
  /** Milliseconds a result stays fresh; the query client's default when unset. */
  staleTime?: number;
  /** Milliseconds an unused result is kept; `0` for an answer that must not be shown again stale. */
  gcTime?: number;
  /** `false` for a read whose failure is an answer (a preview, a check), not a blip; or a rule. */
  retry?: boolean | ((failureCount: number, error: Error) => boolean);
  /** `false` for an audited read: opening it again is a new access, never a background refetch. */
  refetchOnWindowFocus?: boolean;
  /** Poll: a fixed interval in milliseconds, or one decided from the last result (`false` stops). */
  refetchInterval?: number | false | ((data: O | undefined) => number | false);
  /** What the screen reads from the cached answer (a Set made per render, one record of a list). */
  select?: (data: O) => S;
}

export function useEndpointQuery<P extends object, O, S = O>(
  spec: EndpointSpec,
  params: P,
  call: (api: AcademorixClient, params: P) => Promise<O>,
  opts: EndpointQueryOptions<O, S> = {},
) {
  const api = useApi();
  const poll = opts.refetchInterval;
  return useQuery<O, Error, S>({
    ...(opts.select ? { select: opts.select } : {}),
    queryKey: endpointKey(spec, params),
    queryFn: () => call(api, params),
    enabled: opts.enabled,
    ...(opts.keepPrevious ? { placeholderData: keepPreviousData } : {}),
    ...(opts.staleTime !== undefined ? { staleTime: opts.staleTime } : {}),
    ...(opts.gcTime !== undefined ? { gcTime: opts.gcTime } : {}),
    ...(opts.retry !== undefined ? { retry: opts.retry } : {}),
    ...(opts.refetchOnWindowFocus === undefined
      ? {}
      : { refetchOnWindowFocus: opts.refetchOnWindowFocus }),
    ...(poll === undefined
      ? {}
      : {
          refetchInterval:
            typeof poll === "function"
              ? (q: { state: { data: O | undefined } }) => poll(q.state.data)
              : poll,
        }),
    ...cacheOptions(spec),
  });
}

/**
 * A cursor list read page by page: `fetchNextPage()` sends the last page's `nextCursor`, and
 * `hasNextPage` turns false once it is null. `params` never carries a cursor of its own.
 */
export function useEndpointInfiniteQuery<P extends object, O extends { nextCursor: string | null }>(
  spec: EndpointSpec,
  params: P,
  call: (api: AcademorixClient, params: P) => Promise<O>,
  opts: Pick<EndpointQueryOptions<O>, "enabled" | "staleTime"> = {},
) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: infiniteKey(spec, params),
    queryFn: ({ pageParam }) => call(api, pageParams(params, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (last: O) => last.nextCursor,
    enabled: opts.enabled,
    ...(opts.staleTime !== undefined ? { staleTime: opts.staleTime } : {}),
    ...cacheOptions(spec),
  });
}

/** The input without its idempotency key; distributes over a union, so a `kind` still narrows. */
export type WithoutKey<T> = T extends unknown
  ? Omit<T, "idempotencyKey"> & { idempotencyKey?: string }
  : never;

/**
 * What `mutate` takes: the input without its key, and nothing at all when no field is required
 * (a write that only carries its key: `mutate()` as the hand-written hooks allowed).
 */
export type WriteVariables<I> =
  Record<never, never> extends WithoutKey<I> ? WithoutKey<I> | void : WithoutKey<I>;

/**
 * What `mutate` takes when the hook fills in fields the wire needs (`at` null, `sites` empty): the
 * input without its key, with those fields optional.
 */
export type WithDefaults<T, K extends keyof T> = Omit<WithoutKey<T>, K> & Partial<Pick<T, K>>;

/** The object `mutate` was given, or an empty one when it was given nothing. */
function bodyOf(input: unknown): object {
  return typeof input === "object" && input !== null ? input : {};
}

/** What a screen may set on a generated write (ACA-722, ACA-183). */
export interface EndpointMutationOptions<O = unknown, I = unknown, C = unknown> {
  /**
   * TanStack's `networkMode`. The default ("online") PAUSES a write while the device thinks it is
   * offline; "always" tries it at once and shows the error (a quick-add at a desk on a flaky
   * connection), with no library retry, so one press is one write. Omitted = the library's default.
   */
  networkMode?: NetworkMode;
  /**
   * The screen's own cache work once the write answered: an answer put into a list or a view, so
   * it shows before the refresh the write declares brings the same thing. Runs first. Only the
   * hooks the config marks `callbacks` type the answer and the input; the others take none.
   */
  onSuccess?: (data: O, input: I) => void;
  /**
   * Before the request goes out: an answer the screen already knows put into the cache. What it
   * returns (the snapshot to put back) reaches `onError`; `optimisticUpdate` is the usual pair.
   */
  onMutate?: (input: I) => C | Promise<C>;
  /** The write failed: put back what `onMutate` changed. */
  onError?: (error: Error, input: I, context: C | undefined) => void;
  /** `0` for a write whose answer is a bearer secret (a card sheet's client secret): not kept. */
  gcTime?: number;
}

/**
 * `adapt` turns what `mutate` takes into the input, for a hook that keeps the shape a screen
 * already calls it with (`mutate(id)`: a bare id, not `mutate({ id })`).
 */
export function useEndpointMutation<
  I extends { idempotencyKey: string },
  O,
  V = WriteVariables<I>,
  C = unknown,
>(
  spec: EndpointSpec,
  call: (api: AcademorixClient, input: I) => Promise<O>,
  // Not an inference site: what `mutate` takes comes from the call (or the adapter), never from a
  // hook that passes no options (it would read as `unknown` and strip the callers' types).
  options: EndpointMutationOptions<O, NoInfer<V>, NoInfer<C>> = {},
  adapt?: (variables: V) => WithoutKey<I>,
) {
  const api = useApi();
  const qc = useQueryClient();
  const { networkMode, onSuccess, onMutate, onError, gcTime } = options;
  return useMutation<O, Error, V, C>({
    ...(networkMode ? { networkMode, retry: false } : {}),
    ...(gcTime !== undefined ? { gcTime } : {}),
    mutationFn: (variables) =>
      call(api, withIdempotencyKey(adapt ? adapt(variables) : bodyOf(variables)) as unknown as I),
    ...(onMutate ? { onMutate: (variables: V) => onMutate(variables) } : {}),
    ...(onError
      ? { onError: (error, variables, context) => onError(error, variables, context) }
      : {}),
    ...(onSuccess ? { onSuccess: (data, variables) => onSuccess(data, variables) } : {}),
    // settled, not success: an `aborted` write may still have landed, so refresh either way
    onSettled: () =>
      Promise.all(invalidationKeys(spec).map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}

/**
 * The latest event of a streaming endpoint while mounted; null before the first event and on
 * builds without a realtime connection (fixtures, tests). `open` returns its unsubscribe.
 */
export function useEndpointStream<P extends object, T>(
  spec: EndpointSpec,
  params: P | null,
  open: (realtime: Realtime, params: P, push: (event: T) => void) => () => void,
): T | null {
  const realtime = useRealtime();
  const [last, setLast] = useState<T | null>(null);
  const key = params === null ? null : JSON.stringify(endpointKey(spec, params));
  useEffect(() => {
    setLast(null);
    if (!realtime || params === null) return;
    let off: () => void = () => undefined;
    try {
      off = open(realtime, params, setLast as (event: T) => void);
    } catch {
      // no stream on this build: the screen keeps its query data
    }
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands in for spec + params
  }, [realtime, key]);
  return last;
}
