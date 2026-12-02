import type { EntityManager } from "@mikro-orm/postgresql";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { systemAuditMessage } from "#lib/system-audit";
import { tid } from "../../campaigns/services/tenant-sql.service";
import { actorNames } from "../../site/actions/caller-name";

/*
 * The campaign audit trail: every create / edit / schedule / approve / cancel / test send /
 * consent change by a member (`recordAudit`), and what the dispatcher, the unsubscribe link
 * and opt-out keywords do on their own (`recordSystemAudit`, actor "Marketing").
 */

/** Publish `audit.recorded` v1 for one of this service's writes (a member's). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** The same for the dispatcher, unsubscribe links and keywords. */
export async function recordSystemAudit(
  tenantId: string,
  input: Omit<AuditInput, "scopePath"> & { scopePath?: string },
  scopePath: string,
): Promise<void> {
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Marketing", {
      ...input,
      scopePath: input.scopePath ?? scopePath,
    }),
  );
}

/** The academy's root scope path, remembered from members' requests (for system audit). */
export async function rootPathOf(em: EntityManager): Promise<string> {
  const rows = await em.execute<{ root_path: string | null }[]>(
    `SELECT root_path FROM known_tenants WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return rows[0]?.root_path ?? "academy";
}
