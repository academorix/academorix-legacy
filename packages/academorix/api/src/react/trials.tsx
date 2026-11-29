/*
 * Trials (Teams › Trials).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/trials.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. Converting also refreshes enrollment (a registration
 * appears). `trialKeys.board` is the board's generated key (the drag-and-drop board writes it
 * optimistically).
 */
import { endpointKeys } from "../generated/query-keys";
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
