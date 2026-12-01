import { Subscription } from "encore.dev/pubsub";

import { sessionChanged, trialSessionChanged } from "../../../../../../operations/scheduling/src/infra/topics";
import { planChanged } from "../../../../../../money/commerce/src/infra/topics";
import { teamChanged } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { dropSiteData, siteChose, siteShowsPlan } from "../actions/site-v2.action";

/*
 * A record an academy chose for its website changed at the source (plan §6.1, review F5): the
 * academy's cached live data is dropped at once, so the next visit reads the owners again instead
 * of waiting out the cache. Only for records the published site chose; every other change is
 * ignored. The read model filters by the owners' current state anyway (an archived team, a
 * cancelled trial, a retired plan never appears), so this only shortens the window.
 *
 * Plans: commerce's `plan-changed` (created, renamed, repriced, retired): dropped when the site
 * shows that plan's price, in a fees section or as any programme fee.
 */

export const _siteTeams = new Subscription(teamChanged, "marketing-site-team-changed", {
  handler: async (m) => {
    if (await siteChose(m.tenantId, m.team.teamId)) await dropSiteData(m.tenantId);
  },
});

export const _siteSessions = new Subscription(sessionChanged, "marketing-site-session-changed", {
  handler: async (m) => {
    if (m.kind !== "cancelled" && m.kind !== "moved") return;
    if (await siteChose(m.tenantId, m.eventId)) await dropSiteData(m.tenantId);
  },
});

export const _siteTrials = new Subscription(trialSessionChanged, "marketing-site-trial-changed", {
  handler: async (m) => {
    if (await siteChose(m.tenantId, m.session.id)) await dropSiteData(m.tenantId);
  },
});

/** A plan changed: drop the cache when the published site shows its price (exported for tests). */
export async function onPlanChanged(m: { tenantId: string; planId: string }): Promise<void> {
  if (await siteShowsPlan(m.tenantId, m.planId)) await dropSiteData(m.tenantId);
}

export const _sitePlans = new Subscription(planChanged, "marketing-site-plan-changed", {
  handler: onPlanChanged,
});
