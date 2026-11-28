import { newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * The write side of the athlete-import record (row MS-1e / ACA-688), apart from `import-batches.ts` so the importer can call it
 * without importing the undo (which imports the archive). Ids only.
 */

/**
 * Record athletes a run created, in the run's own batch (made on the first one). Called after each created athlete so a run cut short
 * keeps what it had; a resume of the same import (same `runKey`) appends to the same batch.
 */
export async function recordImportedAthletes(
  em: EntityManager,
  tenantId: string,
  userId: string,
  runKey: string,
  athleteIds: readonly string[],
): Promise<void> {
  if (!athleteIds.length) return;
  await em.execute(
    `insert into import_batches (id, tenant_id, kind, run_key, created_by, created_at, status, created_ids)
     values (?, ?, 'athletes', ?, ?, now(), 'done', ?::jsonb)
     on conflict (tenant_id, kind, run_key)
     do update set created_ids = (
       select coalesce(jsonb_agg(distinct v), '[]'::jsonb)
       from jsonb_array_elements(import_batches.created_ids || excluded.created_ids) as t(v)
     )`,
    [newPublicId("importBatch"), tenantId, runKey, userId, JSON.stringify(athleteIds)],
  );
}
