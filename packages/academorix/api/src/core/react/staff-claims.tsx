import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Staff claims (ACA-1507): training hours against a credential (flag `safety.trainingHours`) and
 * mileage claims (flag `finance.mileageClaims`, behind the `expenses` module). Both off everywhere;
 * their screens wait for a board. The person is the session's; a mileage amount is the server's.
 *
 *   useMyTraining(enabled?)            the caller's current credentials with hours this cycle
 *   useTrainingHoursBoard(enabled?)    every staff member's (safety.manage)
 *   useCredentialTraining(id | null)   one credential's entries
 *   useLogTraining(), useSetTrainingTarget()
 *   useMileagePolicy(enabled?)         the academy's rate a km and whether claims are open
 *   useSetMileagePolicy(), useSubmitMileageClaim()   (a claim refreshes the expense lists too)
 *   useMileageClaim(expenseId | null)  the journey behind a mileage expense
 */

const TRAINING = "staffTraining";
const MILEAGE = "mileage";

export const staffClaimKeys = {
  myTraining: [TRAINING, "mine"],
  trainingBoard: [TRAINING, "board"],
  credentialTraining: (credentialId: string) => [TRAINING, "credential", credentialId],
  mileagePolicy: [MILEAGE, "policy"],
  mileageClaim: (expenseId: string) => [MILEAGE, "claim", expenseId],
};

export const useMyTraining = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: staffClaimKeys.myTraining,
    queryFn: () => api.myTraining(),
    enabled,
  });
};

export const useTrainingHoursBoard = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: staffClaimKeys.trainingBoard,
    queryFn: () => api.trainingHoursBoard(),
    enabled,
  });
};

export const useCredentialTraining = (credentialId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: staffClaimKeys.credentialTraining(credentialId ?? ""),
    queryFn: () => api.credentialTraining({ credentialId: credentialId ?? "" }),
    enabled: credentialId !== null,
  });
};

export const useLogTraining = () => useIdempotentWrite("logTraining", { roots: [TRAINING] });
export const useSetTrainingTarget = () =>
  useIdempotentWrite("setTrainingTarget", { roots: [TRAINING] });

export const useMileagePolicy = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: staffClaimKeys.mileagePolicy,
    queryFn: () => api.mileagePolicy(),
    enabled,
  });
};

export const useMileageClaim = (expenseId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: staffClaimKeys.mileageClaim(expenseId ?? ""),
    queryFn: () => api.mileageClaim({ expenseId: expenseId ?? "" }),
    enabled: expenseId !== null,
  });
};

export const useSetMileagePolicy = () =>
  useIdempotentWrite("setMileagePolicy", { roots: [MILEAGE] });
/** A claim is an expense too: the expense lists ("finance") refresh with it. */
export const useSubmitMileageClaim = () =>
  useIdempotentWrite("submitMileageClaim", { roots: [MILEAGE, "finance"] });
