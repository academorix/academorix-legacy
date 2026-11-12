import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Trials (Teams › Trials). Converting also refreshes enrollment (a registration appears). */

export const trialKeys = { board: ["trials", "board"] as const };

export const useTrialBoard = () => {
  const api = useApi();
  return useQuery({ queryKey: trialKeys.board, queryFn: () => api.trialBoard() });
};
export const useCreateTrialSlot = () => usePageWrite("createTrialSlot", ["trials"]);
export const useInviteTrialCandidate = () => usePageWrite("inviteTrialCandidate", ["trials"]);
export const useRecordTrialAttendance = () => usePageWrite("recordTrialAttendance", ["trials"]);
export const useDecideTrialCandidate = () => usePageWrite("decideTrialCandidate", ["trials"]);
export const useConvertTrialCandidate = () =>
  usePageWrite("convertTrialCandidate", ["trials", "enrollment"]);
/** Trial-day video (video.trialDay): also refreshes the trial video reads. */
export const useRecordTrialVideoConsent = () =>
  usePageWrite("recordTrialVideoConsent", ["trials", "trial-video"]);
