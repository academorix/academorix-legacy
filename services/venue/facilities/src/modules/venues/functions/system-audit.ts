import type { AuditInput } from "../../../../../../platform/service-kit/audit";
import { systemAuditMessage } from "../../../../../../platform/service-kit/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";

/**
 * The audit line for work no person does in facilities: the daily hirer-contact retention job (ACA-749). The actor is
 * `system` with the job's name; the tenant is the one the job is sweeping, never a request's. Kept by hand beside the
 * generated `audit-publish.ts` (as front-desk does), so the service declaration and its generated files stay as they
 * are.
 */
export async function recordSystemAudit(
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await auditRecorded.publish(systemAuditMessage(tenantId, system, input));
}
