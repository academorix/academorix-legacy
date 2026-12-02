import { newPublicId } from "@academorix/db";

import { auditRecorded, type AuditRecordedV1 } from "../../../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { actorNames } from "../actions/caller-name";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for a scheduled job or an event handler (no user): the actor is the named system. */
export async function recordSystemAudit(
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await auditRecorded.publish({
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
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  });
}

/** Publish a message built whole (an organization's break-glass line, org-break-glass.ts). */
export async function publishAuditMessage(message: AuditRecordedV1): Promise<void> {
  await auditRecorded.publish(message);
}
