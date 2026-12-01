import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}

/** The same for a write no person made (the worker, the take-down sweep). */
export async function recordSystemAudit(
  tenantId: string,
  actorName: string,
  input: AuditInput,
): Promise<void> {
  const msg = auditMessage(SYSTEM, tenantId, input);
  msg.actor = { userId: null, personId: null, name: actorName, role: "system", onBehalfOf: null };
  await auditRecorded.publish(msg);
}

const SYSTEM: AuthData = {
  userID: "system",
  displayName: "System",
  personID: null,
  method: "bearer",
  sessionID: null,
  tenantID: null,
  activeScopePath: null,
  grants: [],
  grantedPaths: [],
  permissions: [],
  grantsVersion: 0,
};
