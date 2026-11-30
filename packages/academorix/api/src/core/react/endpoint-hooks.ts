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
 *   useEndpointQuery(spec, params, call)       `[resource, op, params]` key; `sensitive` → gcTime 0
 *   useEndpointInfiniteQuery(spec, params, call)  cursor list, page by page (`nextCursor`, limit ≤ 100)
 *   useEndpointMutation(spec, call)            idempotency key added here; declared invalidations
 *   useEndpointStream(spec, params, open)      latest event over the realtime connection, or null
 *
 * Tenant and scope are never in `params`: `validateRegistry()` rejects them before generation.
 */

export interface EndpointQueryOptions<O = unknown> {
  enabled?: boolean;
  /** Keep the last result on screen while the next `params` load (paged and filtered lists). */
  keepPrevious?: boolean;
  /** Milliseconds a result stays fresh; the query client's default when unset. */
  staleTime?: number;
  /** `false` for a read whose failure is an answer (a preview, a check), not a blip. */
  retry?: boolean;
  /** `false` for an audited read: opening it again is a new access, never a background refetch. */
  refetchOnWindowFocus?: boolean;
  /** Poll: a fixed interval in milliseconds, or one decided from the last result (`false` stops). */
  refetchInterval?: number | ((data: O | undefined) => number | false);
}

export function useEndpointQuery<P extends object, O>(
  spec: EndpointSpec,
  params: P,
  call: (api: AcademorixClient, params: P) => Promise<O>,
  opts: EndpointQueryOptions<O> = {},
) {
  const api = useApi();
  const poll = opts.refetchInterval;
  return useQuery({
    queryKey: endpointKey(spec, params),
    queryFn: () => call(api, params),
    enabled: opts.enabled,
    ...(opts.keepPrevious ? { placeholderData: keepPreviousData } : {}),
    ...(opts.staleTime !== undefined ? { staleTime: opts.staleTime } : {}),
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
type WithoutKey<T> = T extends unknown
  ? Omit<T, "idempotencyKey"> & { idempotencyKey?: string }
  : never;

/** What a screen may set on a generated write (ACA-722). */
export interface EndpointMutationOptions {
  /**
   * TanStack's `networkMode`. The default ("online") PAUSES a write while the device thinks it is
   * offline; "always" tries it at once and shows the error (a quick-add at a desk on a flaky
   * connection), with no library retry, so one press is one write. Omitted = the library's default.
   */
  networkMode?: NetworkMode;
}

export function useEndpointMutation<I extends { idempotencyKey: string }, O>(
  spec: EndpointSpec,
  call: (api: AcademorixClient, input: I) => Promise<O>,
  options: EndpointMutationOptions = {},
) {
  const api = useApi();
  const qc = useQueryClient();
  const { networkMode } = options;
  return useMutation<O, Error, WithoutKey<I>>({
    ...(networkMode ? { networkMode, retry: false } : {}),
    mutationFn: (input) => call(api, withIdempotencyKey(input) as unknown as I),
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
