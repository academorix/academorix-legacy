import { Topic } from "encore.dev/pubsub";

/*
 * `competition.team-site-changed` v1 — a team's website switches changed (site-results.ts:
 * "Show this team's results on the website", "Hide scores on the website"). Ids only: no name,
 * no score. Marketing drops the academy's cached live data when its published site shows that
 * team, so the change shows within a minute ("Changes show within a minute", EditorResults).
 */
export interface TeamSiteChangedV1 {
  version: 1;
  /** `team-site:<teamId>:<idempotency key>`: redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  teamId: string;
  occurredAt: string;
}

export const teamSiteChanged = new Topic<TeamSiteChangedV1>("team-site-changed", {
  deliveryGuarantee: "at-least-once",
});
