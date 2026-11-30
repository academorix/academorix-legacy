import { isSiteV2, type SiteDocument, type SiteDocumentV2 } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import {
  fixtureChanged,
  teamSiteChanged,
} from "../../../../../../competitions/competition/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { resultsRefsOf } from "../functions/site-results.function";
import { dropSiteData } from "../actions/site-v2.action";

/*
 * Fixtures and results change at the source (a score entered, a fixture moved or cancelled, a
 * team's website switches): the academy's cached live data is dropped at once when its published
 * site shows that team in a results section, so the site and its widget follow within a minute
 * instead of waiting out the cache (EditorResults: "Changes show within a minute"). Any other
 * team's change is ignored. Ids only in both messages.
 */

/** True when the academy's published v2 site shows `teamId` in a results section (exported for tests). */
export async function siteShowsResultsOf(tenantId: string, teamId: string): Promise<boolean> {
  const doc = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<{ published: SiteDocument | SiteDocumentV2 | null }[]>(
      `SELECT published FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return row?.published ?? null;
  });
  return !!doc && isSiteV2(doc) && resultsRefsOf(doc).includes(teamId);
}

export async function onResultsChanged(m: { tenantId: string; teamId: string }): Promise<void> {
  if (m.teamId && (await siteShowsResultsOf(m.tenantId, m.teamId))) await dropSiteData(m.tenantId);
}

export const _siteResultsFixtures = new Subscription(
  fixtureChanged,
  "marketing-site-results-fixture-changed",
  { handler: onResultsChanged },
);

export const _siteResultsTeams = new Subscription(
  teamSiteChanged,
  "marketing-site-results-team-site-changed",
  { handler: onResultsChanged },
);
