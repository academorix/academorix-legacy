import { fromPublicId, RLS_STATE_SQL, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { info, warn } from "encore.dev/log";

import type { TenantErasureHandledV1 } from "../identity/tenancy/src/infra/topics";

/*
 * The shared core of every service's tenant-erasure handler (apps/academorix/help/src/internal/policies/tenant-erasure.md):
 * on `tenancy.tenant-erasure-requested` v1 `due` (the 30-day grace period ended; the academy is
 * `erasing` and can't be cancelled), remove or anonymise that one academy's data in this
 * service's own database.
 *
 * Two layers, like every other path: the work runs inside `withTenant` (RLS ENABLE + FORCE
 * confines every statement to the tenant) AND every statement carries an explicit
 * `WHERE tenant_id = $1`, so a role that bypasses RLS still touches nothing outside the tenant.
 * The transaction also sets `app.erasing = 'on'`: append-only triggers that admit the erasure
 * path (settings' value_history) let it through; ones that don't refuse, and the table is
 * reported in `retained` instead of failing the run.
 *
 * Policy mapping is the handler's, via options:
 *   retained    — statutory carve-outs never touched here (safeguarding cases, the audit log,
 *                 the ledger): they have their own retention.
 *   anonymise   — financial records: personal fields overwritten, amounts and dates kept.
 *   globalTables— ids-only global rows keyed by the tenant (known_tenants, stripe_events …).
 *
 * After a successful `due` run the service reports `tenancy.tenant-erasure-handled` v1
 * (`reportErasureHandled`: counts and table names only); tenancy flips the academy `erasing` ->
 * `erased` once every service has reported. Services with a custom handler call it themselves.
 *
 * Idempotent by construction: a redelivery deletes / updates zero rows. Counts only are logged
 * and returned — never a value (who / when / what-counts, like every privacy op).
 */

/**
 * A raw SQL fragment as an anonymise assignment value (a typed empty jsonb, a fixed tombstone
 * uuid literal …). Everything else is bound as a parameter. Fragments are author-written SQL,
 * never derived from input.
 */
export class ErasureSQL {
  constructor(readonly sql: string) {}
}

/** `[]` as jsonb — clears a jsonb history / notes column. */
export const EMPTY_JSONB = new ErasureSQL("'[]'::jsonb");
/** The nil uuid — replaces a NOT NULL person reference that must not survive. */
export const TOMBSTONE_UUID = new ErasureSQL("'00000000-0000-0000-0000-000000000000'::uuid");

export interface TenantErasureOptions {
  /** Tenant-owned tables never touched (statutory carve-outs with their own retention). */
  readonly retained?: readonly string[];
  /**
   * Tables anonymised instead of deleted: column → value. Values are bound parameters (never
   * interpolated); `null` clears the column. Run before deletes so FK references from a kept
   * row to a deleted row can be nulled here.
   */
  readonly anonymise?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** RESTRICTIVE-policy settings the delete must see through (e.g. `app.medical_clinical`). */
  readonly restrictedSettings?: readonly string[];
  /**
   * Global tables holding tenant-keyed rows: table → its tenant column. Deleted with the same
   * explicit predicate inside `withGlobal` (no RLS by design). The predicate compares
   * `column::text`, so uuid and text tenant columns both work. Identifiers are validated.
   */
  readonly globalTables?: Readonly<Record<string, string>>;
}

export interface TenantErasureResult {
  /** Rows hard-deleted per table. */
  deleted: Record<string, number>;
  /** Rows anonymised per table. */
  anonymised: Record<string, number>;
  /** Tables left with rows: declared carve-outs, or a trigger that refused (append-only). */
  retained: string[];
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const SETTING = /^app\.[a-z_]+$/;

interface RlsRow {
  table: string;
  enabled: boolean;
  forced: boolean;
  has_policy: boolean;
  has_tenant_id: boolean;
}

function quoted(name: string): string {
  if (!IDENT.test(name)) throw new Error(`tenant-erasure: unexpected table name "${name}"`);
  return `"${name}"`;
}

/** The service's tenant-owned tables (RLS enabled + a tenant policy + a tenant_id column). */
export async function tenantOwnedTables(orm: MikroORM): Promise<string[]> {
  const rows = await orm.em.fork().getConnection().execute<RlsRow[]>(RLS_STATE_SQL);
  return rows
    .filter((r) => r.enabled && r.has_policy && r.has_tenant_id)
    .map((r) => r.table)
    .sort();
}

async function anonymiseTables(
  em: EntityManager,
  uuid: string,
  anonymise: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [table, columns] of Object.entries(anonymise)) {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [column, value] of Object.entries(columns)) {
      if (!IDENT.test(column))
        throw new Error(`tenant-erasure: unexpected column "${table}.${column}"`);
      if (value instanceof ErasureSQL) sets.push(`${quoted(column)} = ${value.sql}`);
      else {
        params.push(value);
        sets.push(`${quoted(column)} = ?`);
      }
    }
    if (sets.length === 0) continue;
    params.push(uuid);
    const r = await em.execute<{ affectedRows?: number }>(
      `UPDATE ${quoted(table)} SET ${sets.join(", ")} WHERE tenant_id = ?::uuid`,
      params,
      "run",
    );
    out[table] = r.affectedRows ?? 0;
  }
  return out;
}

/**
 * Erase one academy's data in this service's database. Anonymised tables first (their FK
 * columns are cleared before a referenced operational row can be deleted), then every other
 * tenant-owned table children-before-parents with savepoint retries, then the global rows.
 */
export async function eraseTenantData(
  orm: MikroORM,
  tenantId: string,
  opts: TenantErasureOptions = {},
): Promise<TenantErasureResult> {
  const uuid = fromPublicId("tenant", tenantId);
  for (const s of opts.restrictedSettings ?? []) {
    if (!SETTING.test(s)) throw new Error(`tenant-erasure: unexpected setting "${s}"`);
  }
  const retained = new Set(opts.retained ?? []);
  for (const t of retained) quoted(t);
  const anonymised = Object.keys(opts.anonymise ?? {});
  const skip = new Set([...retained, ...anonymised]);
  const tables = (await tenantOwnedTables(orm)).filter((t) => !skip.has(t));

  const result = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // Lets append-only triggers that admit the erasure path (settings' value_history) pass.
    await em.execute(`SELECT set_config('app.erasing', 'on', true)`);
    for (const s of opts.restrictedSettings ?? []) {
      await em.execute(`SELECT set_config('${s}', 'on', true)`);
    }
    const anonymisedCounts = await anonymiseTables(em, uuid, opts.anonymise ?? {});
    const deleted: Record<string, number> = {};
    let remaining = [...tables];
    for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
      const next: string[] = [];
      for (const t of remaining) {
        await em.execute("SAVEPOINT tenant_erasure");
        try {
          const r = await em.execute<{ affectedRows?: number }>(
            `DELETE FROM ${quoted(t)} WHERE tenant_id = ?::uuid`,
            [uuid],
            "run",
          );
          deleted[t] = (deleted[t] ?? 0) + (r.affectedRows ?? 0);
          await em.execute("RELEASE SAVEPOINT tenant_erasure");
        } catch {
          // FK-blocked this pass (a parent) or trigger-refused (append-only): retry / report.
          await em.execute("ROLLBACK TO SAVEPOINT tenant_erasure");
          next.push(t);
        }
      }
      if (next.length === remaining.length) break;
      remaining = next;
    }
    return { deleted, anonymised: anonymisedCounts, blocked: remaining };
  });

  for (const t of result.blocked) retained.add(t);
  if (opts.globalTables) {
    await withGlobal(orm, async (em) => {
      for (const [table, column] of Object.entries(opts.globalTables!)) {
        if (!IDENT.test(column))
          throw new Error(`tenant-erasure: unexpected column "${table}.${column}"`);
        const r = await em.execute<{ affectedRows?: number }>(
          `DELETE FROM ${quoted(table)} WHERE ${quoted(column)}::text = ?`,
          [uuid],
          "run",
        );
        result.deleted[table] = (result.deleted[table] ?? 0) + (r.affectedRows ?? 0);
      }
    });
  }
  return {
    deleted: result.deleted,
    anonymised: result.anonymised,
    retained: [...retained].sort(),
  };
}

/**
 * `tenantErasureHandled.publish`, passed by the calling service: Encore attributes a topic
 * publish to the service whose file makes it, so this shared file can't make it.
 *
 *   (m) => tenantErasureHandled.publish(m)
 */
export type ErasureHandledPublisher = (msg: TenantErasureHandledV1) => Promise<unknown>;

/**
 * Tell tenancy this service finished erasing one academy (`tenancy.tenant-erasure-handled` v1).
 * Counts and carve-out table names only. The dedupe key is per academy + service, so a
 * redelivered `due` records the same receipt.
 */
export async function reportErasureHandled(
  publish: ErasureHandledPublisher,
  service: string,
  tenantId: string,
  done: { deleted: number; anonymised: number; retained: readonly string[] },
): Promise<void> {
  await publish({
    version: 1,
    dedupeKey: `erasure-handled:${tenantId}:${service}`,
    tenantId,
    service,
    deleted: done.deleted,
    anonymised: done.anonymised,
    retained: [...done.retained],
    occurredAt: new Date().toISOString(),
  });
}

/**
 * Handle one `tenant-erasure-requested` message for a service. `requested` and `cancelled`
 * change nothing (per-service handlers act only on `due`); an unknown version is skipped with a
 * warning. Returns the result, or null when nothing ran (logged at info either way).
 */
export async function handleTenantErasure(
  publish: ErasureHandledPublisher,
  service: string,
  orm: MikroORM,
  msg: { version: number; kind: string; tenantId: string },
  opts: TenantErasureOptions = {},
): Promise<TenantErasureResult | null> {
  if (msg.version !== 1) {
    warn("tenant-erasure: unknown version, skipped", { service, version: msg.version });
    return null;
  }
  if (msg.kind !== "due") return null;
  const result = await eraseTenantData(orm, msg.tenantId, opts);
  await reportErasureHandled(publish, service, msg.tenantId, {
    deleted: Object.values(result.deleted).reduce((a, b) => a + b, 0),
    anonymised: Object.values(result.anonymised).reduce((a, b) => a + b, 0),
    retained: result.retained,
  });
  const deleted = Object.values(result.deleted).reduce((a, b) => a + b, 0);
  const anonymised = Object.values(result.anonymised).reduce((a, b) => a + b, 0);
  info("tenant-erasure: handled", {
    service,
    tenantId: msg.tenantId,
    deleted,
    anonymised,
    retained: result.retained,
  });
  return result;
}
