import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * The write side of the athlete-import record (row MS-1e / ACA-688), apart from `import-batches.ts` so the importer can call it
 * without importing the undo (which imports the archive). Ids only.
 */

/**
 * Record athletes a run created, in the run's own batch (made on the first one). Called after each created athlete so a run cut short
 * keeps what it had; a resume of the same import (same `runKey`) appends to the same batch.
 *
 * Raw SQL bypasses the entity's public-id mapping, so the batch, tenant and user ids go in as the uuids their columns hold
 * (`fromPublicId`); `created_ids` stays the athletes' public ids, as `ImportBatchRow.createdIds` reads them.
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
    [
      fromPublicId("importBatch", newPublicId("importBatch")),
      fromPublicId("tenant", tenantId),
      runKey,
      fromPublicId("user", userId),
      JSON.stringify(athleteIds),
    ],
  );
}
