import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { actorNames } from "../../../../caller-name";

/** Publish `audit.recorded` v1 for one of activity's facts (comments, QR tokens). Ids only. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}
