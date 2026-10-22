import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { AcademorixClient } from "../client";
import {
  cacheOptions,
  endpointKey,
  invalidationKeys,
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
 *   useEndpointMutation(spec, call)            idempotency key added here; declared invalidations
 *   useEndpointStream(spec, params, open)      latest event over the realtime connection, or null
 *
 * Tenant and scope are never in `params`: `validateRegistry()` rejects them before generation.
 */

export function useEndpointQuery<P extends object, O>(
  spec: EndpointSpec,
  params: P,
  call: (api: AcademorixClient, params: P) => Promise<O>,
  opts: { enabled?: boolean } = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: endpointKey(spec, params),
    queryFn: () => call(api, params),
    enabled: opts.enabled,
    ...cacheOptions(spec),
  });
}

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

export function useEndpointMutation<I extends { idempotencyKey: string }, O>(
  spec: EndpointSpec,
  call: (api: AcademorixClient, input: I) => Promise<O>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<O, Error, WithoutKey<I>>({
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
