import { newPublicId } from "@academorix/db";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { currentRequest } from "encore.dev";

import type { AuditFieldChangeV1, AuditRecordedV1, AuditTargetV1 } from "../platform/audit/events";
import { agentActorOf } from "./agent-actor";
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

export function auditMessage(a: AuthData, tenantId: string, input: AuditInput): AuditRecordedV1 {
  const requestId = currentRequest()?.trace?.traceId ?? newPublicId("event");
  return {
    version: 1,
    dedupeKey: input.dedupeKey ?? newPublicId("event"),
    tenantId,
    scopePath: input.scopePath,
    actor: actorOf(a),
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
 * That session never runs an agent, so `actingFor` wins over `actor`.
 */
export function actorOf(a: AuthData): AuditRecordedV1["actor"] {
  if (a.actingFor)
    return {
      userId: a.actingFor.operatorUserID,
      personId: null,
      name: a.actingFor.operatorName,
      role: "support_operator",
      onBehalfOf: { userId: a.userID, name: a.displayName },
    };
  // F24: the assistant's own call for a member. The member stays the accountable user (their id,
  // their role, their rights); the line says an agent acted, through which tool, for whom.
  const agent = agentActorOf(a);
  if (agent)
    return {
      userId: a.userID,
      personId: a.personID,
      name: "Assistant",
      role: consoleRoleOf(a) ?? "staff",
      onBehalfOf: { userId: agent.onBehalfOf, name: a.displayName },
      kind: "agent",
      tool: agent.tool,
    };
  return {
    userId: a.userID,
    personId: a.personID,
    name: a.displayName,
    role: consoleRoleOf(a) ?? "staff",
    onBehalfOf: null,
    // A scheduled job runs as a member with an allow-listed purpose. `user` is the absence of a
    // kind, so every line from an old or ordinary producer is unchanged.
    ...(a.purpose ? { kind: "job" } : {}),
  };
}

/** The caller's highest console role among their role grants (presentation / audit label). */
export function consoleRoleOf(a: Pick<AuthData, "grants">): string | null {
  const roles = new Set(a.grants.map((g) => g.role).filter((r): r is string => !!r));
  return CONSOLE_ROLE_KEYS.find((r) => roles.has(r)) ?? null;
}
