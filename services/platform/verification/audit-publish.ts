import { auditRecorded } from "../audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { systemAuditMessage } from "../../lib/system-audit";

/** Publish `audit.recorded` v1 for a verification fact. Ids and statuses only, never evidence. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}

/** The same for the provider webhook (no user): the actor is the named system. */
export async function recordSystemAudit(
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await auditRecorded.publish(systemAuditMessage(tenantId, system, input));
}
