import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * One write hook shape for the console-page areas (regions, rosters, trials, private sessions,
 * memberships): a fresh idempotency key unless the caller passes one, then invalidate the
 * area's keys plus "admin" (dashboards) and "audit" (every write is audited).
 */

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;
export type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

export function usePageWrite<K extends keyof AcademorixClient>(
  method: K,
  roots: readonly string[],
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) =>
      (api[method] as (a: Arg<K>) => Promise<Result<K>>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>),
    onSettled: () =>
      Promise.all([...roots, "admin", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}
