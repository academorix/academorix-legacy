import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { systemAuditMessage } from "#lib/system-audit";
import { actorNames } from "../actions/caller-name";

/** Publish `audit.recorded` v1 for one of support's facts (grants, sessions, requests). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for the expiry sweep (no user): the actor is the named system. */
export async function recordSystemAudit(
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await auditRecorded.publish(systemAuditMessage(tenantId, system, input));
}
