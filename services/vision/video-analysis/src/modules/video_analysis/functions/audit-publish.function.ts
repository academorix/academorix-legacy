import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { systemAuditMessage } from "#lib/system-audit";
import { actorNames } from "./caller-name";

/** Publish `audit.recorded` v1 for one of this service's writes (a user's). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for the retention cron and the consent-withdrawal subscriber. */
export async function recordSystemAudit(
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await auditRecorded.publish(systemAuditMessage(tenantId, system, input));
}
