/*
 * Wallet passes (row 2.21): the caller's Apple / Google Wallet membership passes.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/wallet-passes.ts`, written by
 * `pnpm academorix gen hooks` from the endpoint registry and `hooks.config.json`. This file keeps the names
 * screens import. Issue (or re-issue) returns a token that is shown once — never persist it.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { invalidationKeys, withIdempotencyKey } from "../endpoint-registry";
import { endpointKeys, endpointSpecs } from "../generated/query-keys";
import { useApi } from "./api-context";

export {
  useRevokeWalletPassMutation as useRevokeWalletPass,
  useWalletPasses,
} from "../generated/hooks/wallet-passes";

type IssueInput = Parameters<AcademorixClient["issueWalletPass"]>[0];
type IssueResult = Awaited<ReturnType<AcademorixClient["issueWalletPass"]>>;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/**
 * Issue (or re-issue) the caller's pass (ACA-748, MV3). Its answer is a bearer secret (the one-time
 * pass token, the Google save link, the signed Apple file), so cache time zero: the settled mutation
 * leaves the mutation cache as soon as nothing watches it, even when the sheet closed while the
 * request ran. Same idempotency key and refreshes as the generated hook.
 */
export function useIssueWalletPass() {
  const api = useApi();
  const qc = useQueryClient();
  const spec = endpointSpecs.walletPasses.issueWalletPass;
  return useMutation<IssueResult, Error, WithoutKey<IssueInput>>({
    gcTime: 0,
    mutationFn: (input) => api.issueWalletPass(withIdempotencyKey(input) as IssueInput),
    // settled, not success: an `aborted` write may still have landed, so refresh either way
    onSettled: () =>
      Promise.all(invalidationKeys(spec).map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}

export const walletPassKeys = { mine: endpointKeys.walletPasses.walletPasses() };
