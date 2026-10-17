import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Identity verification (row 17.6): verified badges and the admin's "request verification". */

export const verificationKeys = {
  badges: (userIds: readonly string[]) => ["verification", "badges", [...userIds].sort()] as const,
};

/** Verified yes / no for members of the academy; display only, never an access decision. */
export const useVerificationBadges = (userIds: readonly string[]) => {
  const api = useApi();
  return useQuery({
    queryKey: verificationKeys.badges(userIds),
    queryFn: () => api.verificationBadges(userIds),
    enabled: userIds.length > 0,
  });
};

export const useRequestVerification = () => usePageWrite("requestVerification", ["verification"]);
