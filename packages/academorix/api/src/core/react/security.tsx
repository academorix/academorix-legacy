import { useQueryClient } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";

/*
 * Sign-in security. Generated (row 14.4): the reads come from `generated/hooks/security.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import.
 *
 *   useMySecurity(enabled)            the member's factors and the active academy's requirement
 *                                     (`GET /identity/me/security`), fresh for 30 s
 *   useMySignInHistory()              the member's own recent sign-ins, newest first, page by page
 *   useAcademySignIns(q, enabled)     the active academy's members' recent sign-ins (`audit.view`)
 *   useResetStaffSecondStep()         an owner or admin resets a staff member's second step
 *                                     (`staff.security.reset`, ACA-2767); the idempotency key is added
 *                                     by the hook; refreshes the security reads
 *   ACA-2771 (behind identity.accountChanges; the writes add their idempotency key):
 *   useChangeMyPassword()             change, or set a first, password; other devices signed out by
 *                                     default
 *   useMyEmailChange(enabled)         the waiting address change and the last change's undo window
 *   useChangeMyEmail()                after a fresh second step, a code to the new address
 *   useConfirmMyEmail()               the code from the new address changes it
 *   useCancelMyEmailChange()          withdraw the waiting change
 *   useUndoEmailChange()              "This wasn't me" from the previous address (no session)
 *   useProposeStaffEmail()            an owner or admin proposes a staff member's new address
 *                                     (`staff.email.propose`); the member confirms it themselves
 *   useStaffEmailProposal(userId)     this academy's waiting proposal for a staff member
 *   useWithdrawStaffEmailProposal()   withdraw it
 *   ACA-2770 (the list and forget are never behind identity.trustedDevices):
 *   useMyTrustedDevices()             the member's trusted devices and the days the box may offer
 *   useForgetMyTrustedDevice()        "Forget this device"
 *   useForgetMyTrustedDevices()       "Forget all devices"
 */

export {
  useCancelMyEmailChangeMutation as useCancelMyEmailChange,
  useChangeMyEmailMutation as useChangeMyEmail,
  useChangeMyPasswordMutation as useChangeMyPassword,
  useConfirmMyEmailMutation as useConfirmMyEmail,
  useForgetMyTrustedDeviceMutation as useForgetMyTrustedDevice,
  useForgetMyTrustedDevicesMutation as useForgetMyTrustedDevices,
  useInfiniteAcademySignInsPage as useAcademySignIns,
  useInfiniteMySignInHistoryPage as useMySignInHistory,
  useMyEmailChange,
  useMySecurity,
  useMyTrustedDevices,
  useProposeStaffEmailMutation as useProposeStaffEmail,
  useResetStaffSecondStepMutation as useResetStaffSecondStep,
  useStaffEmailProposal,
  useUndoEmailChangeMutation as useUndoEmailChange,
  useWithdrawStaffEmailProposalMutation as useWithdrawStaffEmailProposal,
} from "../generated/hooks/security";

export const securityKeys = {
  mine: endpointKeys.security.mySecurity(),
  history: endpointKeys.security.infiniteMySignInHistoryPage(),
  academy: endpointKeys.security.infiniteAcademySignInsPage(),
  emailChange: endpointKeys.security.myEmailChange(),
  trustedDevices: endpointKeys.security.myTrustedDevices(),
};

/** After a factor changes (passkey added / removed, two-step on / off, new backup codes). */
export const useRefreshMySecurity = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: securityKeys.mine });
};
