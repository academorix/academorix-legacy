// Academorix file contract:
// Purpose: audit publish, part of this unit.
// Boundary: what audit-publish declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { newPublicId } from "@academorix/db";

import { auditRecorded } from "../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";

/** Publish `audit.recorded` v1 for one of this service's writes (or sensitive reads). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}

/** The same for a scheduled job (no user): the actor is the named system. */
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
