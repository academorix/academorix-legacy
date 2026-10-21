import type { Id } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Medical & clearances (M11) hooks. Special-category data: profile reads are never
 * cached (`gcTime: 0`, like safety's medical card) — each open is a fresh, audited read.
 * A write refreshes medical, M2 athlete reads (eligibility), Studio squads and the audit log.
 */

export const medicalKeys = {
  roster: (q = "", teamId = "") => ["medical", "roster", q, teamId] as const,
  profile: (athleteId: string, eventId = "") => ["medical", "profile", athleteId, eventId] as const,
  team: (teamId: string) => ["medical", "team", teamId] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useMedicalWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(
        ["medical", "athlete", "admin", "studio", "audit", "safety"].map((r) =>
          qc.invalidateQueries({ queryKey: [r] }),
        ),
      ),
  });
}

export const useMedicalRoster = (q: { q?: string; teamId?: string } = {}, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: medicalKeys.roster(q.q ?? "", q.teamId ?? ""),
    queryFn: () => api.medicalRoster(q),
    placeholderData: keepPreviousData,
    enabled,
  });
};
/** Every call is an audited read — not cached, not retried on focus. */
export const useMedicalProfile = (
  athleteId: Id<"athlete"> | null | undefined,
  q: { eventId?: Id<"event">; reason?: string } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: medicalKeys.profile(athleteId ?? "", q.eventId ?? ""),
    queryFn: () => api.medicalProfile(athleteId!, q),
    enabled: !!athleteId,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
};
export const useTeamMedicalStatus = (teamId: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: medicalKeys.team(teamId ?? ""),
    queryFn: () => api.teamMedicalStatus(teamId!),
    enabled: !!teamId,
  });
};

export const useUpdateMedicalProfile = () => useMedicalWrite("updateMedicalProfile");
export const useRecordClearance = () => useMedicalWrite("recordClearance");
export const useRecordInjury = () => useMedicalWrite("recordInjury");
export const useAddInjuryEntry = () => useMedicalWrite("addInjuryEntry");
