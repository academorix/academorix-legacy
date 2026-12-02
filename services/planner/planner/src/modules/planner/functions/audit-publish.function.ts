import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { actorNames } from "./caller-name";

/**
 * Publish `audit.recorded` v1 for one of this service's writes. Inside an Impersonation Session
 * the actor is the operator and the member is `onBehalfOf` (platform/service-kit/audit.ts `actorOf`), so a plan an
 * Ops operator makes for an academy records both.
 */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}
