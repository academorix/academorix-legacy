import type { Id, MedicalReadReason } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { cacheOptions } from "../endpoint-registry";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";

/*
 * Medical & clearances (M11) hooks. Special-category data: profile reads are never cached
 * (`gcTime: 0`, like safety's medical card) — each open is a fresh, audited read. A write
 * refreshes medical, the athlete reads (eligibility), Studio squads, safety and the audit log.
 *
 * Generated (row 14.4): the roster, team status and writes come from
 * `generated/hooks/medical.ts` (`pnpm academorix gen hooks`). The profile read stays here: the client's
 * `medicalProfile(athleteId, { eventId, reasonKind })` carries the on-duty session and the picked
 * read reason (ACA-3500; ACA-4042: a listed kind, never free text), which a generated read (one
 * argument) cannot.
 */

export {
  useAddInjuryEntryMutation as useAddInjuryEntry,
  useMedicalRoster,
  useRecordClearanceMutation as useRecordClearance,
  useRecordInjuryMutation as useRecordInjury,
  useTeamMedicalStatus,
  useUpdateMedicalProfileMutation as useUpdateMedicalProfile,
} from "../generated/hooks/medical";

export const medicalKeys = {
  roster: (q = "", teamId = "") =>
    endpointKeys.medical.medicalRoster({ ...(q ? { q } : {}), ...(teamId ? { teamId } : {}) }),
  profile: (athleteId: string, eventId = "", reasonKind = "") =>
    ["medical", "profile", athleteId, eventId, reasonKind] as const,
  team: (teamId: string) => endpointKeys.medical.teamMedicalStatus(teamId),
};

/** Every call is an audited read — not cached, not retried, not refetched on focus. */
export const useMedicalProfile = (
  athleteId: Id<"athlete"> | null | undefined,
  q: { eventId?: Id<"event">; reasonKind?: MedicalReadReason } = {},
) => {
  const api = useApi();
  return useQuery({
    // ACA-3500: a picked reason is part of the read (the phone asks after the server refuses).
    queryKey: medicalKeys.profile(athleteId ?? "", q.eventId ?? "", q.reasonKind ?? ""),
    queryFn: () => api.medicalProfile(athleteId!, q),
    enabled: !!athleteId,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
    ...cacheOptions({ resource: "medical", op: "get", specialCategory: true }),
  });
};
