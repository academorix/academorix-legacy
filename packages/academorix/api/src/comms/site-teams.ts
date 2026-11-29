/**
 * The Teams page of the Website editor (sites revamp wave 3h, board TeamWebsiteSwitches): one read
 * for every team and a staged write. Served by `marketing` (`/marketing/site/teams`); the teams,
 * who may change each and the results switch come from competition, the coach and their answer
 * from tenancy and settings. Tenant and scope come from the session. The server decides what a
 * member may change (`editable`, `canEdit`), what a coach's answer lets show and that an under-9
 * group never shows results; this API never does.
 */
import type { SiteTeamStageInput, SiteTeamsView } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

export interface SiteTeamsApi {
  /** Every active team the member sees with its switches, the shown count and the waiting changes. */
  siteTeams(): Promise<SiteTeamsView>;
  /** Stage switches (only the ones given change); nothing shows on the site until `publishSiteTeams`. */
  stageSiteTeams(
    input: Idempotent & { changes: readonly SiteTeamStageInput[] },
  ): Promise<SiteTeamsView>;
  /** Discard: drop every staged change. */
  discardSiteTeams(input: Idempotent): Promise<SiteTeamsView>;
  /** Publish changes: the staged switches go live (results: competition's own switch). */
  publishSiteTeams(input: Idempotent): Promise<SiteTeamsView>;
}
