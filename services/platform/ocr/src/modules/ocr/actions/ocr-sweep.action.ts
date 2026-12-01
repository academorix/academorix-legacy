// Academorix file contract:
// Purpose: Daily sweep: expires reviews left open past their window and deletes extracted values past retention, in one cross-academy transaction each, behind the internal /internal/ocr/sweep endpoint.
// Boundary: what ocr-sweep.action declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { api } from "encore.dev/api";

import { getOrm } from "../../../database/orm";
import { retentionWindowDays } from "../services/retention-window.service";

/*
 * The daily sweep (ADR 0024 decision 5, PII table): a review left open past `review_due_at` moves
 * to `expired`, and the extracted values of a job confirmed / discarded / expired more than
 * OCR_FIELD_RETENTION_DAYS ago are deleted (the job row keeps ids and codes only). It is the one
 * cross-academy statement in this service: the migration bypass clause, one transaction each.
 */

/** Jobs handled per step and run. shortcut: the rest wait a day; loop if a backlog ever builds. */
export const SWEEP_BATCH = 500;
const DAY_MS = 86_400_000;

async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

export interface OcrSweepResult {
  expired: number;
  purgedJobs: number;
}

export async function runOcrSweep(now: Date = new Date()): Promise<OcrSweepResult> {
  const at = now.toISOString();
  const expired = await withPrivileged((em) =>
    em.execute<{ id: string }[]>(
      `UPDATE ocr_jobs SET status = 'expired', finished_at = ?, updated_at = ?
        WHERE id IN (SELECT id FROM ocr_jobs
                      WHERE status = 'needs_review' AND review_due_at <= ?
                      ORDER BY review_due_at LIMIT ?)
          AND status = 'needs_review'
        RETURNING id`,
      [at, at, at, SWEEP_BATCH],
    ),
  );
  const fieldDays = await retentionWindowDays("retention.ocr.fieldDays");
  const cutoff = new Date(now.getTime() - fieldDays * DAY_MS).toISOString();
  const purged = await withPrivileged((em) =>
    em.execute<{ job_id: string }[]>(
      `DELETE FROM ocr_fields
        WHERE job_id IN (SELECT j.id FROM ocr_jobs j
                          WHERE j.status IN ('confirmed', 'discarded', 'expired')
                            AND j.finished_at <= ?
                            AND EXISTS (SELECT 1 FROM ocr_fields f WHERE f.job_id = j.id)
                          ORDER BY j.finished_at LIMIT ?)
        RETURNING job_id`,
      [cutoff, SWEEP_BATCH],
    ),
  );
  return { expired: expired.length, purgedJobs: new Set(purged.map((r) => r.job_id)).size };
}

/** Internal: the cron's endpoint. */
export const ocrSweepDaily = api(
  { expose: false, method: "POST", path: "/internal/ocr/sweep" },
  async (): Promise<OcrSweepResult> => runOcrSweep(),
);
