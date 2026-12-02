import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { actorNames } from "../actions/caller-name";

/** Publish `audit.recorded` v1 for a sensitive read of commerce (an export): ids and counts only. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}
