import { db } from "./db";
import {
  parseStoredFiles,
  recordFromRow,
  type LedgerFile,
  type NewRoll,
  type RollRecord,
} from "./deploy-ledger";

/*
 * The roll ledger's SQL (ACA-2851 r3; tables in migrations/4_deploy_roll_ledger.up.sql). Only deploy-guard.ts calls it.
 *
 * The tables are RLS ENABLE + FORCE: a row is visible only inside a transaction that set `app.deploy_ledger` to `read`
 * or `write`, and insertable only under `write`. Both functions below are the only places that set it, each inside its
 * own transaction (`set_config(…, true)` lasts until that transaction ends). Nothing here changes or removes a row; the
 * table refuses both for everyone (append-only triggers), whatever the setting.
 */

type Tx = Awaited<ReturnType<typeof db.begin>>;

async function inLedgerTx<T>(mode: "read" | "write", fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.begin();
  try {
    await tx.queryRow`SELECT set_config('app.deploy_ledger', ${mode}, true) AS mode`;
    const out = await fn(tx);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/**
 * Appends one record and the trees it names (a tree already stored is kept as it is: same digest, same content). One
 * record per Encore deploy: when this deploy already has one, nothing is appended and that record's id and digest come
 * back with `inserted: false`.
 */
export async function appendRoll(
  roll: NewRoll,
): Promise<{ inserted: boolean; id: number; digest: string }> {
  return inLedgerTx("write", async (tx) => {
    for (const [digest, files] of roll.trees)
      await tx.exec`
        INSERT INTO deploy_roll_trees (digest, files)
        VALUES (${digest}, ${JSON.stringify(files)}::jsonb)
        ON CONFLICT (digest) DO NOTHING`;
    const row = await tx.queryRow<{ id: string; digest: string }>`
      INSERT INTO deploy_rolls (env, sha, deploy_id, writer, digest, databases)
      VALUES (${roll.env}, ${roll.sha}, ${roll.deployId}, ${roll.writer}, ${roll.digest},
              ${JSON.stringify(roll.databases)}::jsonb)
      ON CONFLICT (deploy_id) DO NOTHING
      RETURNING id::text AS id, digest`;
    if (row) return { inserted: true, id: Number(row.id), digest: row.digest };
    const existing = await tx.queryRow<{ id: string; digest: string }>`
      SELECT id::text AS id, digest FROM deploy_rolls WHERE deploy_id = ${roll.deployId}`;
    if (!existing)
      throw new Error("deploy ledger: a record for this deploy conflicts but cannot be read");
    return { inserted: false, id: Number(existing.id), digest: existing.digest };
  });
}

interface RollRow {
  id: string;
  env: string;
  sha: string;
  deploy_id: string;
  writer: string;
  digest: string;
  databases: string;
  at: string;
}

/**
 * Records with id above `after`, oldest first, at most `limit`, every tree they name, and whether more follow. A row
 * that is not the shape the ledger writes fails the read (never skipped: a guard must not judge on part of the ledger).
 */
export async function readRollPage(
  after: number,
  limit: number,
): Promise<{ records: RollRecord[]; trees: Map<string, LedgerFile[]>; more: boolean }> {
  return inLedgerTx("read", async (tx) => {
    const rows = await tx.queryAll<RollRow>`
      SELECT id::text AS id, env, sha, deploy_id, writer, digest, databases::text AS databases,
             to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
        FROM deploy_rolls
       WHERE id > ${after}
       ORDER BY id
       LIMIT ${limit + 1}`;
    const more = rows.length > limit;
    const records: RollRecord[] = [];
    for (const row of rows.slice(0, limit)) {
      const r = recordFromRow(row);
      if (!r) throw new Error(`deploy ledger: record ${row.id} is not in the ledger's shape`);
      records.push(r);
    }
    const trees = new Map<string, LedgerFile[]>();
    const last = records[records.length - 1];
    if (last) {
      const treeRows = await tx.queryAll<{ digest: string; files: string }>`
        SELECT t.digest, t.files::text AS files
          FROM deploy_roll_trees t
         WHERE t.digest IN (
           SELECT jsonb_array_elements(r.databases) ->> 'tree'
             FROM deploy_rolls r
            WHERE r.id > ${after} AND r.id <= ${last.id})`;
      for (const t of treeRows) {
        const files = parseStoredFiles(t.files);
        if (!files)
          throw new Error(
            `deploy ledger: tree ${t.digest.slice(0, 12)} is not in the ledger's shape`,
          );
        trees.set(t.digest, files);
      }
      for (const r of records)
        for (const d of r.databases)
          if (!trees.has(d.tree))
            throw new Error(`deploy ledger: record ${r.id} names a tree that is not stored`);
    }
    return { records, trees, more };
  });
}
