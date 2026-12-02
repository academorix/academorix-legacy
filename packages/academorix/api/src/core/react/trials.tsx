/*
 * Trials (Teams › Trials).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/trials.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. Converting also refreshes enrollment (a registration
 * appears). `trialKeys.board` is the board's generated key (the drag-and-drop board writes it
 * optimistically).
 */
import { useQuery } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import type { TrialCandidateId } from "../academy/trials";
import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

export {
  useConvertTrialCandidateMutation as useConvertTrialCandidate,
  useCreateTrialSlotMutation as useCreateTrialSlot,
  useDecideTrialCandidateMutation as useDecideTrialCandidate,
  useInviteTrialCandidateMutation as useInviteTrialCandidate,
  useRecordTrialAttendanceMutation as useRecordTrialAttendance,
  useTrialBoard,
} from "../generated/hooks/trials";

export const trialKeys = { board: endpointKeys.trials.trialBoard() };

/** Trial-day video (video.trialDay): also refreshes the trial video reads. */
export const useRecordTrialVideoConsent = () =>
  usePageWrite("recordTrialVideoConsent", ["trials", "trial-video"]);

/** ACA-2584, the family app: my trialists' video consents (a paper form on file to confirm). */
export const myTrialVideoConsentsKey = ["trials", "myVideoConsents"] as const;
export const useMyTrialVideoConsents = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: myTrialVideoConsentsKey,
    queryFn: () => api.myTrialVideoConsents(),
    enabled,
    retry: false,
  });
};

/** The guardian confirms (yes) or withdraws (no) the trial video consent themself. */
export const useSetMyTrialVideoConsent = () =>
  usePageWrite("setMyTrialVideoConsent", ["trials", "trial-video"]);

/** The trial video paper form's scan link, one per trialist. */
export const trialVideoPaperFormFileKey = (candidateId: string) =>
  ["trials", "paperFormFile", candidateId] as const;

/** The trial video paper form's scan: a 5-minute signed link, never cached, re-signed in time. */
export const useTrialVideoPaperFormFileUrl = (candidateId: TrialCandidateId | null) => {
  const api = useApi();
  return useQuery({
    queryKey: trialVideoPaperFormFileKey(candidateId ?? ""),
    queryFn: () =>
      candidateId
        ? api.trialVideoPaperFormFileUrl(candidateId)
        : Promise.reject(new Error("no trialist to sign for")),
    enabled: !!candidateId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
};
