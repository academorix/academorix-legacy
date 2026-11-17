// Academorix file contract:
// Purpose: audit publish, part of this unit.
// Boundary: what audit-publish declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { auditRecorded } from "../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
}
