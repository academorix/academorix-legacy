/*
 * Wallet passes (row 2.21): the caller's Apple / Google Wallet membership passes.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/wallet-passes.ts`, written by
 * `pnpm gen:hooks` from the endpoint registry and `hooks.config.json`. This file keeps the names
 * screens import. Issue (or re-issue) returns a token that is shown once — never persist it.
 */
import { endpointKeys } from "../generated/query-keys";

export {
  useIssueWalletPassMutation as useIssueWalletPass,
  useRevokeWalletPassMutation as useRevokeWalletPass,
  useWalletPasses,
} from "../generated/hooks/wallet-passes";

export const walletPassKeys = { mine: endpointKeys.walletPasses.walletPasses() };
