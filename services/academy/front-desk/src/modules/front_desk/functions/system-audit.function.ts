// Academorix file contract:
// Purpose: system audit function, part of the front_desk module.
// Boundary: what system-audit.function declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { auditRecorded } from "../../../../../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../../../../../lib/audit";
import type { AuthData } from "../../../../../../lib/auth-data";

/** The audit line for a write no person made (the scheduled sweep, a public-link request). */
export async function recordSystemAudit(
  tenantId: string,
  actorName: string,
  input: AuditInput,
): Promise<void> {
  const msg = auditMessage(SYSTEM, tenantId, input);
  msg.actor = { userId: null, personId: null, name: actorName, role: "system", onBehalfOf: null };
  await auditRecorded.publish(msg);
}

const SYSTEM: AuthData = {
  userID: "system",
  displayName: "System",
  personID: null,
  method: "bearer",
  sessionID: null,
  tenantID: null,
  activeScopePath: null,
  grants: [],
  grantedPaths: [],
  permissions: [],
  grantsVersion: 0,
};
