import { Subscription } from "encore.dev/pubsub";

import { sessionChanged } from "../../academy/scheduling/events";
import { teamChanged } from "../../platform/tenancy/events";
import { trialSessionChanged } from "../../academy/scheduling/events";
import { dropSiteData, siteChose } from "./site-v2";

/*
 * A record an academy chose for its website changed at the source (plan §6.1, review F5): the
 * academy's cached live data is dropped at once, so the next visit reads the owners again instead
 * of waiting out the cache. Only for records the published site chose; every other change is
 * ignored. The read model filters by the owners' current state anyway (an archived team, a
 * cancelled trial, a retired plan never appears), so this only shortens the window.
 *
 * Plans: commerce publishes no plan topic today; a retired plan disappears at the end of the
 * 120 s cache (sitePlans reads active plans only). A direct call from commerce is a follow-up.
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
