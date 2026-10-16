import type { EntityManager } from "@mikro-orm/postgresql";

import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { systemAuditMessage } from "../../lib/system-audit";
import { stage } from "./outbox";

/*
 * `audit.recorded` v1 for verification facts, STAGED in the caller's transaction (outbox.ts) and
 * published after commit. Ids, statuses and safe reason codes only — never evidence, a name, a
 * date of birth, a document or registration number, or a restricted (anti-fraud) reason.
 */

/** A person's act (open, consent, start, cancel, deletion request). */
export async function recordAudit(
  em: EntityManager,
  a: AuthData,
  tenantId: string,
  input: AuditInput,
): Promise<void> {
  await stage(em, tenantId, { topic: "audit-recorded", message: auditMessage(a, tenantId, input) });
}

/** The provider webhook, reconciliation or a retention job: the actor is the named system. */
export async function recordSystemAudit(
  em: EntityManager,
  tenantId: string,
  system: string,
  input: AuditInput,
): Promise<void> {
  await stage(em, tenantId, {
    topic: "audit-recorded",
    message: systemAuditMessage(tenantId, system, input),
  });
}
