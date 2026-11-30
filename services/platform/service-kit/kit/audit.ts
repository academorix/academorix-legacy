import { newPublicId } from "@academorix/db";

import type { AuditRecordedV1 } from "../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "../audit";
import type { AuthData } from "../auth-data";

/*
 * The two audit recorders every service has in its `audit-publish.ts`, written once. The publish
 * is an argument, never an import: Encore attributes a `Topic.publish` to the service whose FILE
 * makes it, so each service keeps one line of its own, `(m) => auditRecorded.publish(m)`, and
 * the generator (packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs) writes that file.
 *
 * `recordSystemAudit` is the copy of the 38 hand-written ones, with one deliberate difference found by the check
 * (17 Nov): `idempotencyKey` is `input.idempotencyKey ?? null` like platform/service-kit/system-audit.ts. The hand-written ones
 * always wrote null; no caller passes a key today (verification, person-registry, wearables), so nothing
 * published changes, and a future caller no longer loses its key silently.
 */
export type AuditPublish = (message: AuditRecordedV1) => Promise<unknown>;

export function makeAuditRecorders(publish: AuditPublish) {
  /** Publish `audit.recorded` v1 for one of the service's writes (or sensitive reads). */
  async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
    await publish(auditMessage(a, tenantId, input));
  }

  /** The same for a scheduled job (no user): the actor is the named system. */
  async function recordSystemAudit(
    tenantId: string,
    system: string,
    input: AuditInput,
  ): Promise<void> {
    await publish({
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
    });
  }

  return { recordAudit, recordSystemAudit };
}
