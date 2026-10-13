import { Topic } from "encore.dev/pubsub";

import type { Iso } from "@academorix/domain";

// Re-export topics from tenancy (they are defined there, not here)
export {
  seasonChanged,
  ageRuleChanged,
  windowChanged as registrationWindowChanged,
} from "../../platform/tenancy/events";
export type { RegistrationWindowV1 } from "../../platform/tenancy/events";

/**
 * Structure events (published by structure, subscribed by people, scheduling,
 * development, competition, reports, safety, calendar-sync).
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
