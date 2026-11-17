import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";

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
 * `options` passes optimistic handlers (`onMutate`, `onError`) through unchanged and typed: the
 * mutation context (`TContext`, what `onMutate` returns and `onError` gets back) and the error
 * (`TError`) are inferred from them, and default to `unknown` and `Error` when none are given.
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

export interface IdempotentWriteOptions<
  K extends keyof AcademorixClient,
  TContext = unknown,
  TError = Error,
> {
  /** The query roots refreshed when the write settles, or a function of the input that gives them. */
  roots: readonly string[] | ((input: Arg<K>) => readonly string[]);
  /** `0` for a write whose answer must never be kept once unused. */
  gcTime?: number;
  /**
   * Extra mutation options passed through (optimistic `onMutate` and `onError`). An `onSettled` here
   * runs after the roots are refreshed, never instead of it; `mutationFn` is the hook's own.
   */
  options?: Omit<
    UseMutationOptions<Result<K>, TError, WriteInput<K>, TContext>,
    "mutationFn" | "onSettled"
  > & {
    mutationFn?: never;
    onSettled?: (
      data: Result<K> | undefined,
      error: TError | null,
      input: WriteInput<K>,
      context: TContext | undefined,
    ) => unknown;
  };
}

/** Pure: the mutation options of an idempotent write, given the client and the query client. */
export function idempotentWriteOptions<
  K extends keyof AcademorixClient,
  TContext = unknown,
  TError = Error,
>(
  api: AcademorixClient,
  qc: Pick<QueryClient, "invalidateQueries">,
  method: K,
  { roots, gcTime, options }: IdempotentWriteOptions<K, TContext, TError>,
) {
  return {
    ...options,
    ...(gcTime !== undefined ? { gcTime } : {}),
    mutationFn: (input: WriteInput<K>): Promise<Result<K>> => {
      const full = { ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() };
      return (api[method] as unknown as (a: Arg<K>) => Promise<Result<K>>)(full as Arg<K>);
    },
    onSettled: async (
      data: Result<K> | undefined,
      error: TError | null,
      input: WriteInput<K>,
      context?: TContext,
    ) => {
      const list = typeof roots === "function" ? roots(input as Arg<K>) : roots;
      await Promise.all(list.map((r) => qc.invalidateQueries({ queryKey: [r] })));
      // a caller's own onSettled runs after the refresh (check-3 note: it was silently replaced)
      await options?.onSettled?.(data, error, input, context);
    },
  };
}

/** An idempotent write of `method` that refreshes `roots` when it settles. */
export function useIdempotentWrite<
  K extends keyof AcademorixClient,
  TContext = unknown,
  TError = Error,
>(
  method: K,
  opts: IdempotentWriteOptions<K, TContext, TError>,
): UseMutationResult<Result<K>, TError, WriteInput<K>, TContext> {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, TError, WriteInput<K>, TContext>(
    idempotentWriteOptions(api, qc, method, opts) as UseMutationOptions<
      Result<K>,
      TError,
      WriteInput<K>,
      TContext
    >,
  );
}
