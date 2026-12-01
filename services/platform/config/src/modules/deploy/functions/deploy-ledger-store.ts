import { db } from "../../../database/database";
import {
  parseStoredFiles,
  recordFromRow,
  type LedgerFile,
  type NewRoll,
  type RetiredRecord,
  type RollPage,
  type RollRecord,
  type UnreadableRecord,
} from "./deploy-ledger";
import type { NewRetire, RetireAppend } from "../../deploy_retire/functions/deploy-retire";

/*
 * The roll ledger's SQL (ACA-2851 r3; tables in migrations/4_deploy_roll_ledger.up.sql; the retire list, r4, in
 * migrations/5_deploy_roll_retires.up.sql). Only deploy-guard.ts calls it.
 *
 * The tables are RLS ENABLE + FORCE: a row is visible only inside a transaction that set `app.deploy_ledger` to `read`,
 * `write` or `retire`; a record or tree is insertable only under `write`, a retire only under `retire` (which may read
 * records, to bind the retire to one, but write none). `inLedgerTx` below is the only place that sets it, inside its own
 * transaction (`set_config(…, true)` lasts until that transaction ends). Nothing here changes or removes a row; the
 * tables refuse both for everyone (append-only triggers), whatever the setting.
 */

type Tx = Awaited<ReturnType<typeof db.begin>>;

async function inLedgerTx<T>(
  mode: "read" | "write" | "retire",
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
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
    // JSON goes in as `${JSON.stringify(x)}::text::jsonb`, as identity's stores write it: a parameter
    // typed jsonb takes the JS string as one JSON string value (jsonb_typeof 'string'), which the
    // trees' array CHECK refuses and the guard's jsonb_array_elements read cannot open (22d r6).
    for (const [digest, files] of roll.trees)
      await tx.exec`
        INSERT INTO deploy_roll_trees (digest, files)
        VALUES (${digest}, ${JSON.stringify(files)}::text::jsonb)
        ON CONFLICT (digest) DO NOTHING`;
    const row = await tx.queryRow<{ id: string; digest: string }>`
      INSERT INTO deploy_rolls (env, sha, deploy_id, writer, digest, databases)
      VALUES (${roll.env}, ${roll.sha}, ${roll.deployId}, ${roll.writer}, ${roll.digest},
              ${JSON.stringify(roll.databases)}::text::jsonb)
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
  retire_id: string | null;
  retire_reason: string | null;
  retire_proposer: string | null;
  retire_approver: string | null;
  retired_at: string | null;
}

const DIGEST = /^[0-9a-f]{64}$/;

/**
 * Rows with id above `after`, oldest first, at most `limit`, and whether more follow. A retired row is served as its
 * retire and never parsed (so a row a later reader cannot parse can still be retired); a row that is not the shape the
 * ledger writes, or that names a tree that is missing or malformed, is served as unreadable with its id and digest
 * (never skipped, never half-read: the guard treats it as an unreadable ledger). Every other row is a record, with
 * every tree it names.
 */
export async function readRollPage(after: number, limit: number): Promise<RollPage> {
  return inLedgerTx("read", async (tx) => {
    const rows = await tx.queryAll<RollRow>`
      SELECT r.id::text AS id, r.env, r.sha, r.deploy_id, r.writer, r.digest, r.databases::text AS databases,
             to_char(r.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
             x.id::text AS retire_id, x.reason AS retire_reason, x.proposer AS retire_proposer,
             x.approver AS retire_approver,
             to_char(x.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS retired_at
        FROM deploy_rolls r
        LEFT JOIN deploy_roll_retires x ON x.record_id = r.id
       WHERE r.id > ${after}
       ORDER BY r.id
       LIMIT ${limit + 1}`;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const parsed: RollRecord[] = [];
    const retired: RetiredRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    const unreadableRow = (row: RollRow): UnreadableRecord => ({
      id: Number(row.id),
      digest: DIGEST.test(row.digest) ? row.digest : null,
    });
    for (const row of page) {
      if (
        row.retire_id !== null &&
        row.retire_reason !== null &&
        row.retire_proposer !== null &&
        row.retire_approver !== null &&
        row.retired_at !== null
      ) {
        retired.push({
          id: Number(row.id),
          retire: Number(row.retire_id),
          reason: row.retire_reason,
          proposer: row.retire_proposer,
          approver: row.retire_approver,
          at: row.retired_at,
        });
        continue;
      }
      const r = recordFromRow(row);
      if (r) parsed.push(r);
      else unreadable.push(unreadableRow(row));
    }
    const lastRow = page[page.length - 1];
    const lastId = lastRow ? Number(lastRow.id) : null;
    const trees = new Map<string, LedgerFile[]>();
    const records: RollRecord[] = [];
    if (lastId !== null && parsed.length) {
      const treeRows = await tx.queryAll<{ digest: string; files: string }>`
        SELECT t.digest, t.files::text AS files
          FROM deploy_roll_trees t
         WHERE t.digest IN (
           SELECT jsonb_array_elements(r.databases) ->> 'tree'
             FROM deploy_rolls r
            WHERE r.id > ${after} AND r.id <= ${lastId}
              AND NOT EXISTS (SELECT 1 FROM deploy_roll_retires x WHERE x.record_id = r.id))`;
      for (const t of treeRows) {
        const files = parseStoredFiles(t.files);
        if (files) trees.set(t.digest, files);
      }
      for (const r of parsed) {
        if (r.databases.every((d) => trees.has(d.tree))) records.push(r);
        else unreadable.push({ id: r.id, digest: r.digest });
      }
      unreadable.sort((a, b) => a.id - b.id);
    }
    // Only the trees a served record names leave the store.
    const named = new Set(records.flatMap((r) => r.databases.map((d) => d.tree)));
    const served = new Map<string, LedgerFile[]>();
    for (const [k, v] of trees) if (named.has(k)) served.set(k, v);
    return { records, trees: served, retired, unreadable, more, lastId };
  });
}

/**
 * Appends one retire, bound to the record it names: inserted only when this environment's ledger holds that record id
 * with that digest (INSERT … SELECT from the record), and only once per record (a second retire of the same record
 * appends nothing and answers the first one's id). The table also refuses one person, one key fingerprint or one key
 * material as both proposer and approver, and a retire of a record of another environment or with another digest
 * (migration 5).
 */
export async function appendRetire(r: NewRetire): Promise<RetireAppend> {
  return inLedgerTx("retire", async (tx) => {
    const row = await tx.queryRow<{ id: string }>`
      INSERT INTO deploy_roll_retires
        (record_id, env, record_digest, reason, issued_at, proposer, approver, proposer_key, approver_key,
         proposer_key_material, approver_key_material, proposer_signature, approver_signature)
      SELECT d.id, d.env, d.digest, ${r.reason}, ${r.issued}::timestamptz, ${r.proposer}, ${r.approver},
             ${r.proposerKey}, ${r.approverKey}, ${r.proposerKeyMaterial}, ${r.approverKeyMaterial},
             ${r.proposerSignature}, ${r.approverSignature}
        FROM deploy_rolls d
       WHERE d.id = ${r.record} AND d.env = ${r.env} AND d.digest = ${r.recordDigest}
      ON CONFLICT (record_id) DO NOTHING
      RETURNING id::text AS id`;
    if (row) return { kind: "inserted", id: Number(row.id) };
    const existing = await tx.queryRow<{ id: string }>`
      SELECT x.id::text AS id
        FROM deploy_roll_retires x
       WHERE x.record_id = ${r.record} AND x.env = ${r.env}`;
    if (existing) return { kind: "duplicate", id: Number(existing.id) };
    return { kind: "no_record" };
  });
}
