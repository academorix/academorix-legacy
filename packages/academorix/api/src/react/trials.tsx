/*
 * Trials (Teams › Trials).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/trials.ts` (`pnpm gen:hooks`); this
 * file keeps the names screens import. Converting also refreshes enrollment (a registration
 * appears). `trialKeys.board` is the board's generated key (the drag-and-drop board writes it
 * optimistically). The trial-day video consent (video.trialDay) is generated too (F15j) and also
 * refreshes the trial video reads.
 */
import { endpointKeys } from "../generated/query-keys";

export {
  useConvertTrialCandidateMutation as useConvertTrialCandidate,
  useCreateTrialSlotMutation as useCreateTrialSlot,
  useDecideTrialCandidateMutation as useDecideTrialCandidate,
  useInviteTrialCandidateMutation as useInviteTrialCandidate,
  useRecordTrialAttendanceMutation as useRecordTrialAttendance,
  useRecordTrialVideoConsentMutation as useRecordTrialVideoConsent,
  useTrialBoard,
} from "../generated/hooks/trials";

export const trialKeys = { board: endpointKeys.trials.trialBoard() };
