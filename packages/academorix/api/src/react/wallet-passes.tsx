import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Wallet passes (row 2.21): the caller's Apple / Google Wallet membership passes. */

export const walletPassKeys = { mine: ["walletPasses"] as const };

export const useWalletPasses = () => {
  const api = useApi();
  return useQuery({ queryKey: walletPassKeys.mine, queryFn: () => api.walletPasses() });
};

/** Issue (or re-issue) a membership pass. The token in the result is shown once — never persist it. */
export const useIssueWalletPass = () => usePageWrite("issueWalletPass", ["walletPasses"]);
export const useRevokeWalletPass = () => usePageWrite("revokeWalletPass", ["walletPasses"]);
