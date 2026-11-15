import { newIdempotencyKey } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/*
 * Fixtures and results in the console (decision 06-E; canvas EditorResults): the Results
 * section's team list and each team's two website switches, over competition's endpoints
 * (`services/academy/competition/site-results.ts`):
 *
 *   GET /competition/site/teams              siteResultTeams
 *   GET /competition/teams/:teamId/site      teamSite
 *   PUT /competition/teams/:teamId/site      saveTeamSite
 *
 * The calls go through the console's API client by name; until the route table in
 * `@academorix/api` maps them (lead: the w3-results report, "API wiring"), the client answers
 * "not available" and the screens show that state. Every write carries an idempotency key and
 * refreshes both reads. Tenant and scope come from the session, never from here.
 */

/** One team as the Results section and the team's page see it (competition's `TeamSiteWire`). */
export interface TeamSite {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  showResults: boolean;
  /** Always true for an under-9 team (it cannot be turned off). */
  hideScores: boolean;
  underNine: boolean;
  competition: string | null;
  format: string | null;
  matches: number;
  editable: boolean;
  updatedAt: string | null;
}

interface ResultsApi {
  siteResultTeams(): Promise<{ teams: TeamSite[] }>;
  teamSite(teamId: string): Promise<TeamSite>;
  saveTeamSite(i: {
    idempotencyKey: string;
    teamId: string;
    showResults: boolean;
    hideScores: boolean;
  }): Promise<TeamSite>;
}

/** The client, read through the names the route table maps (see the note above). */
const useResultsApi = (): ResultsApi => useApi() as unknown as ResultsApi;

const KEYS = {
  teams: ["competition", "site-teams"] as const,
  team: (teamId: string) => ["competition", "site-team", teamId] as const,
  all: ["competition"] as const,
};

/** The active teams the member sees, with their website switches (the section's list). */
export function useSiteResultTeams(enabled = true) {
  const api = useResultsApi();
  return useQuery({
    queryKey: KEYS.teams,
    queryFn: () => api.siteResultTeams(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** One team's website switches (the team's page). */
export function useTeamSite(teamId: string | null) {
  const api = useResultsApi();
  return useQuery({
    queryKey: KEYS.team(teamId ?? ""),
    queryFn: () => api.teamSite(teamId!),
    enabled: !!teamId,
    retry: false,
  });
}

/** Change a team's two switches; both reads refresh after. */
export function useSaveTeamSite() {
  const api = useResultsApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { teamId: string; showResults: boolean; hideScores: boolean }) =>
      api.saveTeamSite({ ...i, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (next) => {
      qc.setQueryData(KEYS.team(next.teamId), next);
      qc.setQueryData<{ teams: TeamSite[] }>(KEYS.teams, (old) =>
        old ? { teams: old.teams.map((t) => (t.teamId === next.teamId ? next : t)) } : old,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEYS.all }),
  });
}
