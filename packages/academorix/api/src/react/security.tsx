import { useQueryClient } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";

/*
 * Sign-in security. Generated (row 14.4): the reads come from `generated/hooks/security.ts`
 * (`pnpm gen:hooks`); this file keeps the names screens import.
 *
 *   useMySecurity(enabled)            the member's factors and the active academy's requirement
 *                                     (`GET /identity/me/security`), fresh for 30 s
 *   useMySignInHistory()              the member's own recent sign-ins, newest first, page by page
 *   useAcademySignIns(q, enabled)     the active academy's members' recent sign-ins (`audit.view`)
 *   useResetStaffSecondStep()         an owner or admin resets a staff member's second step
 *                                     (`staff.security.reset`, ACA-2767); the idempotency key is added
 *                                     by the hook; refreshes the security reads
 */

export {
  useInfiniteAcademySignInsPage as useAcademySignIns,
  useInfiniteMySignInHistoryPage as useMySignInHistory,
  useMySecurity,
  useResetStaffSecondStepMutation as useResetStaffSecondStep,
} from "../generated/hooks/security";

export const securityKeys = {
  mine: endpointKeys.security.mySecurity(),
  history: endpointKeys.security.infiniteMySignInHistoryPage(),
  academy: endpointKeys.security.infiniteAcademySignInsPage(),
};

/** After a factor changes (passkey added / removed, two-step on / off, new backup codes). */
export const useRefreshMySecurity = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: securityKeys.mine });
};
