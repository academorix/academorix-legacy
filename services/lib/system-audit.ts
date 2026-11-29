import { newPublicId } from "@academorix/db";

import type { AuditRecordedV1 } from "../platform/audit/src/infra/topics";
import type { AuditInput } from "./audit";

/*
 * `audit.recorded` v1 for work no user performs directly — a cron, a webhook worker, a job.
 * The actor is `system` with a label ("Footbar webhook", "Link expiry"); the tenant is the one
 * the job resolved from its own records, never from a request body.
 */
export function systemAuditMessage(
  tenantId: string,
  system: string,
  input: AuditInput,
): AuditRecordedV1 {
  return {
    version: 1,
    dedupeKey: input.dedupeKey ?? newPublicId("event"),
    tenantId,
    scopePath: input.scopePath,
    actor: { userId: null, personId: null, name: system, role: "system", onBehalfOf: null },
    action: input.action,
    target: {
      type: input.target.type,
      id: input.target.id,
      label: input.target.label ?? null,
      athleteId: input.target.athleteId ?? null,
      eventId: input.target.eventId ?? null,
      parent: input.target.parent ?? null,
    },
    changes: input.changes ?? [],
    reason: input.reason ?? null,
    requestId: newPublicId("event"),
    idempotencyKey: input.idempotencyKey ?? null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  };
}
