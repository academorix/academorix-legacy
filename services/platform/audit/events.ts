import { Topic } from "encore.dev/pubsub";

/*
 * `audit.recorded` v1 — publish one per write (and per read of a sensitive record).
 * Publishers import only this Topic from here; the audit service is the sole subscriber.
 *
 * Tenant, scope and actor must come from the publisher's AuthData, never from its input.
 * `dedupeKey` makes redelivery safe: the same key is sealed once per tenant.
 */

export interface AuditActorV1 {
  userId: string | null;
  personId: string | null;
  name: string;
  /** A role key, or "system" for jobs and webhooks. */
  role: string;
  onBehalfOf: { userId: string; name: string } | null;
  /**
   * How a member's own action reached us when it was not their session (ACA-2718): an approved
   * write from a linked chat is `assistant_<channel>`. Absent = the member's session.
   */
  via?: string | null;
}

export interface AuditTargetV1 {
  type: string;
  id: string;
  label: string | null;
  athleteId: string | null;
  eventId: string | null;
  parent: { type: string; id: string } | null;
}

export interface AuditFieldChangeV1 {
  field: string;
  /** JSON-compatible values; omitted when the side did not exist. */
  before?: unknown;
  after?: unknown;
  /** "public" | "internal" | "pii" | "special" */
  class: string;
}

export interface AuditRecordedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  scopePath: string;
  actor: AuditActorV1;
  /** An action key from @academorix/audit's catalog (`grant.given`, `scope.saved`, …). */
  action: string;
  target: AuditTargetV1;
  changes: AuditFieldChangeV1[];
  reason: string | null;
  requestId: string;
  idempotencyKey: string | null;
  ipHash: string | null;
  uaHash: string | null;
  occurredAt: string;
}

export const auditRecorded = new Topic<AuditRecordedV1>("audit-recorded", {
  deliveryGuarantee: "at-least-once",
});
