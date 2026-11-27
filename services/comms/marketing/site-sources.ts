import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { verification } from "~encore/clients";

import { sessionChanged, trialSessionChanged } from "../../academy/scheduling/events";
import { planChanged } from "../../money/commerce/events";
import { teamChanged } from "../../platform/tenancy/events";
import { caseDecided } from "../../platform/verification/events";
import { dropSiteData, siteChose, siteShowsPlan } from "./site-v2";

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

/*
 * The Verified marks (SITE-T34, ACA-1045; CTO decision 26 Nov). The verification service decides
 * who is verified NOW (`POST /internal/verification/site-marks`: not expired, not revoked); the
 * website only shows the answer. `verificationMarksSource` is the platform's `SiteMarksSource`
 * (services/lib/site-marks-source.ts on the sites revamp, registered with `useSiteMarksSource`),
 * so production reads this service and never the demo marks table. Fail closed: an error or an
 * unreadable answer is "no mark", never an earlier answer.
 */

/** What the verification service says about one academy (the `SiteMarksReading` shape). */
export interface VerificationMarksReading {
  academy: { verified: boolean; checkedOn: string | null };
  coaches: Readonly<Record<string, { verified: boolean }>>;
}

/** The platform's marks source: the verification service, read for the host's academy. */
export const verificationMarksSource = {
  async read(q: {
    tenantId: string;
    coachRefs: readonly string[];
  }): Promise<VerificationMarksReading | null> {
    try {
      const r = await verification.siteMarks({ tenantId: q.tenantId, coachRefs: [...q.coachRefs] });
      return r && typeof r === "object" && r.academy ? r : null;
    } catch (e) {
      warn("site marks: verification unreadable", {
        code: (e as { code?: string }).code ?? "unknown",
      });
      return null;
    }
  },
};

/** Decisions that can change a website mark: an academy's business check or a staff check. */
const MARK_PURPOSES: ReadonlySet<string> = new Set([
  "business_payouts",
  "staff_onboarding",
  "tenant_admin",
]);

/** A check was decided: drop the academy's cached live data so a revoked mark leaves at once. */
export async function onCaseDecided(m: { tenantId: string; purpose: string }): Promise<void> {
  if (MARK_PURPOSES.has(m.purpose)) await dropSiteData(m.tenantId);
}

export const _siteMarks = new Subscription(caseDecided, "marketing-site-mark-changed", {
  handler: onCaseDecided,
});
