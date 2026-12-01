import type { SiteTeamsView } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";

import {
  useDiscardSiteTeamsMutation,
  usePublishSiteTeamsMutation,
  useStageSiteTeamsMutation,
} from "../generated/hooks/marketing";
import { endpointKeys } from "../generated/query-keys";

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
 *
 * Generated (ACA-183): the read and the three writes come from `generated/hooks/marketing.ts`
 * (`pnpm gen:hooks`; resource "marketing" in services/endpoints.json, the "marketing" domain of
 * hooks.config.json). A write puts its answer (the whole page) into the cached read at once through
 * the typed `onSuccess`, before the refresh the write declares.
 */

export const siteTeamKeys = { page: endpointKeys.marketing.siteTeams() };

export { useSiteTeams } from "../generated/hooks/marketing";

/** The typed `onSuccess` of every write here: the page the write answered replaces the cached read. */
function usePutPage() {
  const qc = useQueryClient();
  return { onSuccess: (view: SiteTeamsView) => qc.setQueryData(siteTeamKeys.page, view) };
}

export const useStageSiteTeams = () => useStageSiteTeamsMutation(usePutPage());

export const useDiscardSiteTeams = () => useDiscardSiteTeamsMutation(usePutPage());

export const usePublishSiteTeams = () => usePublishSiteTeamsMutation(usePutPage());
