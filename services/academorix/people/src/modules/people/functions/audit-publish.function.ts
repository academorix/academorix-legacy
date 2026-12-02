import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { auditMessage, type AuditInput, SYSTEM_ACTOR_NAMES } from "#lib/audit";
import { actorNames } from "../../athletes/actions/caller-name";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for a write no person made (the scheduled sweep, a public-link request). */
export async function recordSystemAudit(
  tenantId: string,
  actorName: string,
  input: AuditInput,
): Promise<void> {
  const msg = auditMessage(SYSTEM, tenantId, input, SYSTEM_ACTOR_NAMES);
  msg.actor = { userId: null, personId: null, name: actorName, role: "system", onBehalfOf: null };
  await auditRecorded.publish(msg);
}

export const SYSTEM: AuthData = {
  userID: "system",
  personID: null,
  method: "bearer",
  sessionRef: null,
  actorLabel: "System",
  tenantID: null,
  activeScopePath: null,
  grants: [],
  grantedPaths: [],
  permissions: [],
  grantsVersion: 0,
};
