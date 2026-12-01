import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { error as logError } from "encore.dev/log";

import { getOrm } from "../../../database/orm";
import { kybRequirementState, REGISTER_DEFAULT_REQUESTER } from "./register-domain";

/*
 * The KYB case as a row of the requirements register (ACA-2586). The case stays the process (provider
 * sessions, the linked people, the review); the register row `business_verification` is what the
 * Requirements centre and the gates read. It mirrors the academy's newest organization case:
 * `kybRequirementState` maps the case status to a requirement state, and this one function writes it.
 *
 * It is called wherever a case's status can change (opening the case, the provider webhook, a manual
 * review, an appeal) and again on every gate read, so the row can never be older than the case: it only
 * writes when the state or the case differs. Dependency-free on purpose (cases.ts, webhook.ts and kyb.ts
 * all call it): no endpoint, no audit; the case's own audit already records the status change.
 */

interface CaseFacts {
  id: string;
  status: string;
  root_path: string;
  requested_by: string;
  created_at: Date;
  updated_at: Date;
  verified_at: Date | null;
}

/** Mirror the academy's newest KYB case into its `business_verification` row. Idempotent. */
export async function syncBusinessRequirement(em: EntityManager, tenantId: string): Promise<void> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const [c] = await em.execute<CaseFacts[]>(
    `SELECT id::text AS id, status, root_path, requested_by::text AS requested_by,
            created_at, updated_at, verified_at
       FROM verification_cases
      WHERE tenant_id = ?::uuid AND subject_kind = 'organization' AND purpose = 'business_payouts'
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [tenantUuid],
  );
  if (!c) return;
  const state = kybRequirementState(c.status);
  await em.execute(
    `INSERT INTO requirements
       (id, tenant_id, root_path, kind, requester, state, case_id, created_by, created_at, updated_at, decided_at)
     VALUES (?::uuid, ?::uuid, ?, 'business_verification', ?, ?, ?::uuid, ?::uuid, ?, ?, ?)
     ON CONFLICT (tenant_id, kind, requester) WHERE is_current DO UPDATE
       SET state = EXCLUDED.state, case_id = EXCLUDED.case_id, updated_at = EXCLUDED.updated_at,
           decided_at = EXCLUDED.decided_at
     WHERE requirements.state IS DISTINCT FROM EXCLUDED.state
        OR requirements.case_id IS DISTINCT FROM EXCLUDED.case_id`,
    [
      fromPublicId("requirement", newPublicId("requirement")),
      tenantUuid,
      c.root_path,
      REGISTER_DEFAULT_REQUESTER.business_verification,
      state,
      c.id,
      c.requested_by,
      c.created_at,
      c.updated_at,
      state === "approved" ? c.verified_at : null,
    ],
  );
}

/**
 * The same, after the case's own transaction committed (the webhook, a manual review): its own tenant
 * transaction. A failure is logged with the academy id only and never thrown back: the case's status
 * change stands, and the next gate read heals the row.
 */
export async function syncBusinessRequirementAfterCommit(tenantId: string): Promise<void> {
  try {
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      syncBusinessRequirement(em, tenantId),
    );
  } catch (e) {
    logError("verification: business requirement not mirrored from its case", {
      tenantId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}
