import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  auditMessage,
  type AuditInput,
  SYSTEM_ACTOR_NAMES,
} from "../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { actorNames } from "./caller-name";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for a write no person made (the worker, the take-down sweep). */
export async function recordSystemAudit(
  tenantId: string,
  actorName: string,
  input: AuditInput,
): Promise<void> {
  const msg = auditMessage(SYSTEM, tenantId, input, SYSTEM_ACTOR_NAMES);
  msg.actor = { userId: null, personId: null, name: actorName, role: "system", onBehalfOf: null };
  await auditRecorded.publish(msg);
}

const SYSTEM: AuthData = {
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
