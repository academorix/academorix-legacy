// Academorix file contract:
// Purpose: Holds the internal endpoint the daily cron calls and the run that deletes provider-held evidence past its deadline at the provider, then marks the reference and audits it.
// Boundary: what evidence-retention.action declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { toPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { recordSystemAudit } from "../../verification/functions/audit-publish.function";
import type { IndividualVerificationProvider } from "../../verification/functions/domain.function";
import { getOrm } from "../../../database/orm";
import { providerByKey } from "../drivers/provider-registry.driver";

/*
 * Evidence retention (backlog 17.4). Each terminal result recorded an evidence *reference* with a
 * `delete_after` deadline (webhook.ts). This sweep asks the provider to delete the evidence it
 * holds, then marks the reference `deleted_at` and audits `verification_evidence.deleted`.
 *
 * The provider call comes first: a reference is only marked once the provider confirms (or no
 * longer has it), so a failure is retried on the next run instead of being forgotten. It is the
 * one cross-academy read in this service and goes through `withPrivileged` (the migration bypass
 * clause, one transaction at a time); the audit names the academy each row belongs to.
 */

/** Rows handled per run; the rest wait for the next run (shortcut: raise or loop if a backlog builds). */
export const RETENTION_BATCH = 200;

async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

interface DueRow {
  id: string;
  tenant_id: string;
  case_id: string;
  provider: string;
  provider_ref: string;
  root_path: string;
}

export interface RetentionResult {
  due: number;
  deleted: number;
  failed: number;
}

export async function runEvidenceRetention(
  now = new Date(),
  resolve: (key: string) => IndividualVerificationProvider | null = providerByKey,
): Promise<RetentionResult> {
  const due = await withPrivileged((em) =>
    em.execute<DueRow[]>(
      `SELECT e.id, e.tenant_id, e.case_id, e.provider, e.provider_ref, c.root_path
         FROM verification_evidence e JOIN verification_cases c ON c.id = e.case_id
        WHERE e.deleted_at IS NULL AND e.delete_after <= ?
        ORDER BY e.delete_after LIMIT ?`,
      [now.toISOString(), RETENTION_BATCH],
    ),
  );
  const out: RetentionResult = { due: due.length, deleted: 0, failed: 0 };

  for (const r of due) {
    const provider = resolve(r.provider);
    if (!provider) {
      warn("verification retention: no adapter for provider", { provider: r.provider });
      out.failed++;
      continue;
    }
    try {
      await provider.deleteEvidence(r.provider_ref);
      const marked = await withPrivileged((em) =>
        em.execute(
          `UPDATE verification_evidence SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING id`,
          [now.toISOString(), r.id],
        ),
      );
      out.deleted++;
      // A concurrent run marked it first: that run audits it.
      if (marked.length === 0) continue;
      const tenantId = toPublicId("tenant", r.tenant_id);
      await recordSystemAudit(tenantId, "Verification retention", {
        action: "verification_evidence.deleted",
        scopePath: r.root_path,
        target: { type: "verification_evidence", id: toPublicId("verificationEvidence", r.id) },
        changes: [
          { field: "case", after: toPublicId("verificationCase", r.case_id), class: "public" },
          { field: "provider", after: r.provider, class: "public" },
        ],
        dedupeKey: `verification:evidence-deleted:${r.id}`,
      });
    } catch (e) {
      out.failed++;
      // Ids only: the provider ref and the error text never carry personal data, but stay out anyway.
      error("verification retention: evidence not deleted", {
        evidence: r.id,
        provider: r.provider,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

/** Internal: the cron's endpoint. */
export const evidenceRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/verification/evidence-retention" },
  async (): Promise<RetentionResult> => runEvidenceRetention(),
);
