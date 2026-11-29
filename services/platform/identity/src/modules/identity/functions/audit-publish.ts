import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "../../../../../../lib/audit";
import type { AuthData } from "../../../../../../lib/auth-data";

/** Publish `audit.recorded` v1 for one of this service's academy writes (API keys). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}
