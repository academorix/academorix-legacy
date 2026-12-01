/*
 * Wallet passes (row 2.21): the caller's Apple / Google Wallet membership passes.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/wallet-passes.ts`, written by
 * `pnpm academorix gen hooks` from the endpoint registry and `hooks.config.json`. This file keeps the names
 * screens import. Issue (or re-issue) returns a token that is shown once — never persist it.
 */
import { useIssueWalletPassMutation } from "../generated/hooks/wallet-passes";
import { endpointKeys } from "../generated/query-keys";

export {
  useRevokeWalletPassMutation as useRevokeWalletPass,
  useWalletPasses,
} from "../generated/hooks/wallet-passes";

/**
 * Issue (or re-issue) the caller's pass (ACA-748, MV3). Its answer is a bearer secret (the one-time
 * pass token, the Google save link, the signed Apple file), so cache time zero: the settled mutation
 * leaves the mutation cache as soon as nothing watches it, even when the sheet closed while the
 * request ran. Same idempotency key and refreshes as the generated hook.
 */
export const useIssueWalletPass = () => useIssueWalletPassMutation({ gcTime: 0 });

export const walletPassKeys = { mine: endpointKeys.walletPasses.walletPasses() };
