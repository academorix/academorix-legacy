import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * One idempotent write (front-end sweep piece 1, group glue-h01): the 16 per-domain wrappers
 * (`useCommerceWrite`, `useSafetyWrite`, `useCommunityWrite`, ...) all do the same four things:
 * take the input without its key, add a fresh `idempotencyKey` when the caller gave none (a
 * retry passes the same one back), call `api[method]`, and refresh some query roots once the write
 * settles. This hook does it once; a domain keeps its own exported hooks and only states its roots.
 *
 * The roots are exactly the ones given (no root is added implicitly), so a domain's refresh list
 * stays what it was. `gcTime` is for a write whose answer is a bearer secret (a pay link: `0`).
 * `options` passes optimistic handlers (`onMutate`, `onError`) through unchanged.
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

/** The input of an idempotent write: the call's argument with the key made optional. */
export type WriteInput<K extends keyof AcademorixClient> = Omit<Arg<K>, "idempotencyKey"> & {
  idempotencyKey?: string;
};

export interface IdempotentWriteOptions<K extends keyof AcademorixClient> {
  /** The query roots refreshed when the write settles, or a function of the input that gives them. */
  roots: readonly string[] | ((input: Arg<K>) => readonly string[]);
  /** `0` for a write whose answer must never be kept once unused. */
  gcTime?: number;
  /** Extra mutation options passed through as they are (optimistic `onMutate` and `onError`). */
  options?: Record<string, unknown>;
}

/** Pure: the mutation options of an idempotent write, given the client and the query client. */
export function idempotentWriteOptions<K extends keyof AcademorixClient>(
  api: AcademorixClient,
  qc: Pick<QueryClient, "invalidateQueries">,
  method: K,
  { roots, gcTime, options }: IdempotentWriteOptions<K>,
) {
  return {
    ...options,
    ...(gcTime !== undefined ? { gcTime } : {}),
    mutationFn: (input: WriteInput<K>): Promise<Result<K>> => {
      const full = { ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() };
      return (api[method] as unknown as (a: Arg<K>) => Promise<Result<K>>)(full as Arg<K>);
    },
    onSettled: (_data: unknown, _error: unknown, input: WriteInput<K>) => {
      const list = typeof roots === "function" ? roots(input as Arg<K>) : roots;
      return Promise.all(list.map((r) => qc.invalidateQueries({ queryKey: [r] })));
    },
  };
}

/** An idempotent write of `method` that refreshes `roots` when it settles. */
export function useIdempotentWrite<K extends keyof AcademorixClient>(
  method: K,
  opts: IdempotentWriteOptions<K>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation(idempotentWriteOptions(api, qc, method, opts));
}
