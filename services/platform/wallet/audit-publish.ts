import { auditRecorded } from "../audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";

/** Publish `audit.recorded` v1 for a wallet-pass fact. Ids and kind only, never the token. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}
