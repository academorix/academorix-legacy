import { useMutation, useQuery } from "@tanstack/react-query";

import type { MemberRecoveryApi } from "../platform/member-recovery";
import { useApi } from "./api-context";

/*
 * A member's self-serve recovery (ACA-2768). Public routes (the person can't sign in), so no
 * idempotency key: start answers the same every time, verify spends its code once, cancel is
 * idempotent on the server. The server decides everything; these only ask and present.
 *
 *   useStartMemberRecovery()              email a code (the same answer for every address)
 *   useVerifyMemberRecovery()             the code, in the browser that asked: the waiting request
 *   useMemberRecoveryStatus(token)        the request again, by this browser's status token
 *   useCancelMemberRecovery()             "This wasn't me": stop it, sign every device out
 */

type Api = MemberRecoveryApi;

export const useStartMemberRecovery = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: Parameters<Api["startMemberRecovery"]>[0]) =>
      api.startMemberRecovery(input),
  });
};

export const useVerifyMemberRecovery = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: Parameters<Api["verifyMemberRecovery"]>[0]) =>
      api.verifyMemberRecovery(input),
  });
};

/** Never cached across tokens; re-read on focus (the wait may end, or someone may stop it). */
export const useMemberRecoveryStatus = (token: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: ["member-recovery", "status", token],
    queryFn: () => api.memberRecoveryStatus({ token: token ?? "" }),
    enabled: !!token,
    staleTime: 0,
    gcTime: 0,
  });
};

export const useCancelMemberRecovery = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: Parameters<Api["cancelMemberRecovery"]>[0]) =>
      api.cancelMemberRecovery(input),
  });
};
