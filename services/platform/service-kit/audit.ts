import { newPublicId } from "@academorix/db";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { currentRequest } from "encore.dev";

import type { AuditFieldChangeV1, AuditRecordedV1, AuditTargetV1 } from "../audit/src/infra/topics";
import type { AuthData } from "./auth-data";

/*
 * Build `audit.recorded` v1 for a write. Tenant, scope and actor come from AuthData —
 * callers pass only what happened. Each service publishes from its own `audit-publish.ts`
 * (Encore attributes a publish to the service whose file makes it), importing only the Topic
 * from audit/events.ts — the one cross-service import allowed.
 */
export interface AuditInput {
  action: string;
  scopePath: string;
  target: Partial<AuditTargetV1> & { type: string; id: string };
  changes?: AuditFieldChangeV1[];
  reason?: string | null;
  idempotencyKey?: string | null;
  /** Stable key for this fact; defaults to a fresh id (publish once per write). */
  dedupeKey?: string;
}

/**
 * The names an audit actor carries (ACA-2952 trace leak lane 1): AuthData holds ids only, so the
 * service's `audit-publish.ts` fetches them per write from identity (lib/caller-name.ts
 * `actorNames`) and passes them in.
 */
export interface ActorNames {
  /** The caller's display name. */
  name: string;
  /** Inside an Impersonation Session: the operator's display name; else null. */
  operatorName: string | null;
}

/** The names of the server's own SYSTEM actor (its actor is replaced by the system's name anyway). */
export const SYSTEM_ACTOR_NAMES: ActorNames = { name: "System", operatorName: null };

export function auditMessage(
  a: AuthData,
  tenantId: string,
  input: AuditInput,
  names: ActorNames,
): AuditRecordedV1 {
  const requestId = currentRequest()?.trace?.traceId ?? newPublicId("event");
  return {
    version: 1,
    dedupeKey: input.dedupeKey ?? newPublicId("event"),
    tenantId,
    scopePath: input.scopePath,
    actor: actorOf(a, names),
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
    requestId,
    idempotencyKey: input.idempotencyKey ?? null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  };
}

/**
 * The audit actor. Inside an Impersonation Session (spec 046) the actor is the operator, with
 * the impersonated member as `onBehalfOf` — the record's history reads "by <operator> on behalf
 * of <member>", and a `record.viewed` reaches the family's access log with the operator's id.
 */
export function actorOf(a: AuthData, names: ActorNames): AuditRecordedV1["actor"] {
  if (a.actingFor)
    return {
      userId: a.actingFor.operatorUserID,
      personId: null,
      name: names.operatorName ?? "Operator",
      role: "support_operator",
      onBehalfOf: { userId: a.userID, name: names.name },
    };
  return {
    userId: a.userID,
    personId: a.personID,
    name: names.name,
    role: consoleRoleOf(a) ?? "staff",
    onBehalfOf: null,
    // ACA-2718: an approved write from a linked chat says so ("through the Assistant on WhatsApp").
    ...(a.aiChannelWrite ? { via: `assistant_${a.aiChannelWrite.channel}` } : {}),
  };
}

/** The caller's highest console role among their role grants (presentation / audit label). */
export function consoleRoleOf(a: Pick<AuthData, "grants">): string | null {
  const roles = new Set(a.grants.map((g) => g.role).filter((r): r is string => !!r));
  return CONSOLE_ROLE_KEYS.find((r) => roles.has(r)) ?? null;
}
