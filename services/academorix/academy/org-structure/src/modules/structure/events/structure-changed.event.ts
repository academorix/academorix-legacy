// Academorix file contract:
// Purpose: Declares the StructureChangedV1 message and the at-least-once structure-changed topic that people, scheduling, development, competition, reports, safety and calendar-sync subscribe to.
// Boundary: what structure-changed.event declares and nothing the rest of the structure module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

import type { Iso } from "@academorix/domain";

/**
 * Structure events (published by structure, subscribed by people, scheduling,
 * development, competition, reports, safety, calendar-sync). Season / window / age-rule
 * events belong to tenancy (`services/platform/identity/tenancy/src/infra/topics.ts`), the seasons' owner.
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
