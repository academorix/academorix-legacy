import { Topic } from "encore.dev/pubsub";

import type { Iso } from "@academorix/domain";

/**
 * Structure events (published by structure, subscribed by people, scheduling,
 * development, competition, reports, safety, calendar-sync). Season / window / age-rule
 * events belong to tenancy (`services/platform/tenancy/events.ts`), the seasons' owner.
 *
 * Every event carries a revision so subscribers can drop out-of-order redeliveries.
 */

export interface StructureChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "organization_created" | "branch_created" | "team_created" | "branch_moved";
  revision: number;
  /** The scope node that was created/moved. */
  scopeId: string;
  scopePath: string;
  occurredAt: Iso;
}

export const structureChanged = new Topic<StructureChangedV1>("structure-changed", {
  deliveryGuarantee: "at-least-once",
});
