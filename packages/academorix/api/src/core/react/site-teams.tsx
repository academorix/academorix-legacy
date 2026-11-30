import type { SiteTeamStageInput, SiteTeamsView } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { useApi } from "./api-context";

/*
 * The Teams page of the Website editor (board TeamWebsiteSwitches), over `SiteTeamsApi`
 * (src/core/comms/site-teams.ts). Every write returns the whole page, which replaces the cached read.
 *
 *   useSiteTeams           every team with its switches, "4 of 5 teams shown", "2 changes waiting"
 *   useStageSiteTeams      stage switches (nothing changes on the site yet)
 *   useDiscardSiteTeams    Discard
 *   usePublishSiteTeams    Publish changes (the live data and the results switch follow)
 *
 * The server says who may change what (`canEdit`, `editable`), what a coach's answer lets show and
 * that an under-9 group never shows results; the screen only draws it.
 */

export const siteTeamKeys = { page: ["marketing", "site-teams"] as const };

export function useSiteTeams(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteTeamKeys.page,
    queryFn: () => api.siteTeams(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

function useTeamsWrite<I extends object>(
  call: (
    api: ReturnType<typeof useApi>,
    input: I & { idempotencyKey: string },
  ) => Promise<SiteTeamsView>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: I) => call(api, withIdempotencyKey(i)),
    onSuccess: (view) => qc.setQueryData(siteTeamKeys.page, view),
    // The competition's results switch and the site follow a publish: refresh the page either way.
    onSettled: () => void qc.invalidateQueries({ queryKey: siteTeamKeys.page }),
  });
}

export const useStageSiteTeams = () =>
  useTeamsWrite<{ changes: readonly SiteTeamStageInput[] }>((api, i) => api.stageSiteTeams(i));

export const useDiscardSiteTeams = () =>
  useTeamsWrite<Record<string, never>>((api, i) => api.discardSiteTeams(i));

export const usePublishSiteTeams = () =>
  useTeamsWrite<Record<string, never>>((api, i) => api.publishSiteTeams(i));
