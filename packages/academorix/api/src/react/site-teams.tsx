import type { SiteTeamStageInput, SiteTeamsView } from "@academorix/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";

/*
 * The Teams page of the Website editor (board TeamWebsiteSwitches), over `SiteTeamsApi`
 * (src/site-teams.ts). Every write returns the whole page, which replaces the cached read.
 *
 *   useSiteTeams           every team with its switches, "4 of 5 teams shown", "2 changes waiting"
 *   useStageSiteTeams      stage switches (nothing changes on the site yet)
 *   useDiscardSiteTeams    Discard
 *   usePublishSiteTeams    Publish changes (the live data and the results switch follow)
 *
 * The server says who may change what (`canEdit`, `editable`), what a coach's answer lets show and
 * that an under-9 group never shows results; the screen only draws it.
 *
 * Generated (ACA-183): the read comes from `generated/hooks/marketing.ts` (`pnpm gen:hooks`;
 * resource "marketing" in services/endpoints.json, the "marketing" domain of hooks.config.json).
 *
 * Stays here, with its reason: the three writes answer with the whole page, which replaces the
 * cached read at once (`setQueryData`) instead of waiting for a refetch; a generated write only
 * refreshes.
 */

export const siteTeamKeys = { page: endpointKeys.marketing.siteTeams() };

export { useSiteTeams } from "../generated/hooks/marketing";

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
