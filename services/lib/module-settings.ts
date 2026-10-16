import {
  fromPublicId,
  NoTenantError,
  TENANT_FILTER,
  toPublicId,
  type TenantFilterArgs,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * A module's academy-scope settings in the Settings Service (spec 049, task 9).
 *
 * A service that used to keep one row of academy settings in its own table declares the fields
 * as `<module>.<field>` keys (`services/<svc>/settings-definitions.ts`, listed in
 * `platform/settings/definitions.ts`) and reads and writes them through this helper:
 *
 *   read   `settings.tenantValuesInternal` — the academy's stored value, else the platform's,
 *          else the key's default. Works for a member's request and for a job with no member
 *          (a cron, an event subscriber): the tenant is the one `withTenant` entered.
 *   write  `settings.importLegacyOverrides` — the settings service's system move, recorded as
 *          the member who saved (`actor`), after the owning service's own permission check,
 *          validation and audit. The keys are `operatorOnly`, so the generic
 *          `PUT /settings/values` stays closed to academy members; the service endpoint is
 *          the one editor.
 *   move   the academy's former table row is copied into Setting Values on its first read and
 *          then deleted. The copy is idempotent (an equal value is left alone), so two reads
 *          racing move it once.
 *
 * The helper holds no product literal: the field list, the legacy table and the mapping
 * between the stored shape and the service's own shape belong to the caller.
 *
 * shortcut: a write is two steps (the version check, then the move call) and not one
 * transaction across two databases; a write landing between them wins silently — acceptable
 * for a settings page edited by a few owners.
 */

/** The slice of the generated `settings` client this helper needs (structural, so tests fake it). */
export interface ModuleSettingsPort {
  tenantValuesInternal(req: { tenantId: string; prefix: string }): Promise<{
    entries: {
      key: string;
      value: unknown;
      rowVersion: number;
      updatedBy: string | null;
      updatedAt: string | null;
    }[];
  }>;
  importLegacyOverrides(req: {
    rows: { layer: "tenant"; tenantId: string; key: string; value: unknown }[];
    actor?: string;
  }): Promise<{ written: number; unchanged: number }>;
}

/** The academy's former row, as the legacy table held it. */
export interface LegacyRow {
  /** Field name → value, in the stored shape (only fields the row actually carried). */
  values: Record<string, unknown>;
  /** The member who last saved it (uuid or `usr_…`), when known. */
  updatedBy: string | null;
}

export interface LegacyStore {
  /** Read the academy's row on the caller's own EntityManager (null = nothing left to move). */
  peek(em: EntityManager): Promise<LegacyRow | null>;
  /** Delete the row in its OWN committed transaction (see `read`). */
  drop(tenantId: string): Promise<void>;
}

export interface ModuleSnapshot<S> {
  values: S;
  /**
   * Optimistic-concurrency version: the sum of the academy's stored `<module>.*` row versions
   * (a change or a reset of any field raises it).
   */
  version: number;
  /** The last member who wrote any field (`usr_…`), null for defaults or system moves. */
  updatedBy: string | null;
  /** The last write time (ISO), null while every field is a default. */
  updatedAt: string | null;
}

export interface ModuleSettingsConfig<S extends object> {
  /** Key prefix without the dot: `commerce` → keys `commerce.<field>`. */
  module: string;
  /** Every stored field (the key is `${module}.${field}`). */
  fields: readonly (keyof S & string)[];
  /** Values for a field no stored row and no key default covers (never expected: a safety net). */
  defaults: () => S;
  port: ModuleSettingsPort;
  legacy?: LegacyStore;
  /** Recorded as the writer of a moved row whose `updatedBy` is unknown. */
  systemActor: string;
  /**
   * Keep each academy's snapshot for `ttlMs` (for a hot path such as a delivery pipeline). The
   * service's own writes drop it at once, and a `settings-changed` subscriber of the service
   * calls `invalidate` (the Topic import is the one allowed cross-service import).
   */
  cache?: { ttlMs: number; now?: () => number };
}

/** The tenant uuid of the `withTenant` this EntityManager runs in; throws outside one. */
export function tenantUuidOf(em: EntityManager): string {
  const p = em.getFilterParams<TenantFilterArgs>(TENANT_FILTER) as TenantFilterArgs | undefined;
  if (!p?.tenantId) throw new NoTenantError();
  return fromPublicId("tenant", p.tenantId);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `usr_…` as is; a bare uuid (a legacy `updated_by` column) becomes its public id. */
function asUserId(v: string): string {
  return v.startsWith("usr_") ? v : toPublicId("user", v);
}

export interface ModuleSettings<S extends object> {
  read(em: EntityManager): Promise<ModuleSnapshot<S>>;
  /** Drop the cached snapshot of an academy (`ten_…`); null drops every academy's. */
  invalidate(tenantId: string | null): void;
  /**
   * Write the fields of `patch` that differ from `current` as `by` (`usr_…`). Returns the new
   * snapshot, or `null` when `expectedVersion` is given and no longer matches.
   */
  write(
    em: EntityManager,
    current: ModuleSnapshot<S>,
    patch: Partial<S>,
    by: string,
    expectedVersion?: number,
  ): Promise<ModuleSnapshot<S> | null>;
}

export function createModuleSettings<S extends object>(
  cfg: ModuleSettingsConfig<S>,
): ModuleSettings<S> {
  const prefix = `${cfg.module}.`;
  const keyOf = (f: string) => `${prefix}${f}`;
  const now = cfg.cache?.now ?? Date.now;
  const cached = new Map<string, { at: number; snap: ModuleSnapshot<S> }>();

  async function moveLegacy(em: EntityManager, tenantId: string): Promise<void> {
    if (!cfg.legacy) return;
    const row = await cfg.legacy.peek(em);
    if (!row) return;
    const rows = cfg.fields
      .filter((f) => row.values[f] !== undefined)
      .map((f) => ({
        layer: "tenant" as const,
        tenantId,
        key: keyOf(f),
        value: row.values[f] ?? null,
      }));
    if (rows.length)
      await cfg.port.importLegacyOverrides({
        rows,
        actor: row.updatedBy ? asUserId(row.updatedBy) : cfg.systemActor,
      });
    // Its own committed step: the import above is already committed in settings, so a rollback
    // of the caller's transaction must not bring the row back (a later read would re-import it
    // over a value saved since).
    await cfg.legacy.drop(tenantId);
  }

  async function read(em: EntityManager): Promise<ModuleSnapshot<S>> {
    const tenantId = toPublicId("tenant", tenantUuidOf(em));
    const hit = cfg.cache ? cached.get(tenantId) : undefined;
    if (hit && now() - hit.at < cfg.cache!.ttlMs) return hit.snap;
    await moveLegacy(em, tenantId);
    const { entries } = await cfg.port.tenantValuesInternal({ tenantId, prefix });
    const values = { ...cfg.defaults() } as Record<string, unknown>;
    for (const f of cfg.fields) {
      const e = entries.find((x) => x.key === keyOf(f));
      if (e && e.value !== undefined && e.value !== null) values[f] = e.value;
    }
    const latest = entries
      .filter((e) => e.updatedAt)
      .sort((a, b) => (a.updatedAt! < b.updatedAt! ? 1 : -1))[0];
    const snap: ModuleSnapshot<S> = {
      values: values as S,
      version: entries.reduce((n, e) => n + e.rowVersion, 0),
      updatedBy: latest?.updatedBy?.startsWith("usr_") ? latest.updatedBy : null,
      updatedAt: latest?.updatedAt ?? null,
    };
    if (cfg.cache) cached.set(tenantId, { at: now(), snap });
    return snap;
  }

  return {
    read,
    invalidate(tenantId) {
      if (tenantId === null) cached.clear();
      else cached.delete(tenantId);
    },
    async write(em, current, patch, by, expectedVersion) {
      if (expectedVersion !== undefined && current.version !== expectedVersion) return null;
      const tenantId = toPublicId("tenant", tenantUuidOf(em));
      const cur = current.values as Record<string, unknown>;
      const next = patch as Record<string, unknown>;
      const rows = cfg.fields
        .filter((f) => next[f] !== undefined && !same(next[f], cur[f]))
        .map((f) => ({ layer: "tenant" as const, tenantId, key: keyOf(f), value: next[f] }));
      if (rows.length) {
        await cfg.port.importLegacyOverrides({ rows, actor: by });
        cached.delete(tenantId);
      }
      return read(em);
    },
  };
}
