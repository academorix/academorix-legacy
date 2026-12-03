import { newPublicId } from "@academorix/db";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { actorNames } from "../actions/caller-name";

/**
 * ACA-4003: the audit label of a clinical record is neutral. An injury's own label is its
 * diagnosis and a clearance's kind is medical detail: neither is ever a `target.label` (a reader
 * with `audit.view` but not `audit.reveal_special` could read and search it). The record id is
 * the target id; the values, where kept, sit in the special-category diff.
 */
export const NEUTRAL_AUDIT_LABEL = {
  injury: "Injury record",
  clearance: "Clearance record",
} as const satisfies Record<"injury" | "clearance", string>;

/** Publish `audit.recorded` v1 for one of this service's writes (or sensitive reads). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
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
