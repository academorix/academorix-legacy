import { fromPublicId, newPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import { checkValue, resolveKey } from "@academorix/settings";
import { api, APIError } from "encore.dev/api";

import { caller, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { publishChanged } from "./audit-publish";
import { layerOf, parseSelector, type ValueRow } from "./chain";
import { getOrm } from "./orm";
import { effectiveSet } from "./read";
import { definitionOf } from "./registry";
import { openSecret } from "./secrets";
import type { EffectiveSetWire } from "./wire";

/*
 * Internal endpoints (expose: false): callable only from other services of this app.
 */

/**
 * The Effective Set for a consuming service, for the request's own AuthData (tenant and user
 * never come from the body). `services/lib/settings-client.ts` caches it per tenant.
 */
export const effectiveInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/effective" },
  async (req: { scope?: string }): Promise<EffectiveSetWire> =>
    guard(async () => effectiveSet(caller(), parseSelector(req.scope))),
);

export interface TenantValuesRequest {
  /** ten_… — at most 50 (one account's academies). */
  tenantIds: string[];
  /** Public, tenant-scoped, ungated keys only. */
  keys: string[];
}

export interface TenantValuesWire {
  tenantId: string;
  entries: { key: string; value: unknown }[];
}

/**
 * Academy-scope Effective Values of a few public keys for several academies at once (spec 049
 * Req 11; spec 044 Req 5.8 / 7.5): identity needs the strictest password minimum / shortest
 * session across an account's memberships, at sign-in and password-set time, where no tenant
 * AuthData exists. Values only (platform → tenant), never pii or secret keys, never a node or
 * user layer. Each academy's rows are read inside its own `withTenant` (RLS).
 */
export const tenantValuesInternal = api(
  { expose: false, method: "POST", path: "/internal/settings/tenant-values" },
  async (req: TenantValuesRequest): Promise<{ tenants: TenantValuesWire[] }> =>
    guard(async () => {
      if (req.tenantIds.length > 50) throw APIError.invalidArgument("50 tenants per call at most");
      const defs = req.keys.map(definitionOf);
      for (const def of defs)
        if (def.sensitivity !== "public" || !def.scopes.includes("tenant") || def.planGate)
          throw APIError.invalidArgument(`${def.key} is not readable across academies`);
      const orm = await getOrm();
      const platform = layerOf(
        "platform",
        null,
        await withGlobal(orm, (em) =>
          em.execute<ValueRow[]>(
            `SELECT key, value, enforced, cleared, version, seq FROM platform_values WHERE key = ANY(?::text[])`,
            [`{${req.keys.join(",")}}`],
          ),
        ),
      );
      const tenants: TenantValuesWire[] = [];
      for (const tenantId of new Set(req.tenantIds)) {
        const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.execute<ValueRow[]>(
            `SELECT key, value, enforced, cleared, version, seq FROM scope_values
             WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND key = ANY(?::text[])`,
            [fromPublicId("tenant", tenantId), `{${req.keys.join(",")}}`],
          ),
        );
        const layers = [platform, layerOf("tenant", null, rows)];
        tenants.push({
          tenantId,
          entries: defs.map((def) => ({ key: def.key, value: resolveKey(def, layers).value })),
        });
      }
      return { tenants };
    }),
);

interface ReadSecretRequest {
  /** The calling service — must be the module that declared the key. */
  caller: string;
  key: string;
}

/**
 * A secret's plaintext for the caller's academy, to the module that declared the key only
 * (e.g. notifications reading a provider credential). Never exposed; never logged; `sensitive`
 * keeps the response out of traces.
 */
export const readSecret = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/settings/read-secret",
    sensitive: true,
  },
  async (req: ReadSecretRequest): Promise<{ value: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const def = definitionOf(req.key);
      if (def.sensitivity !== "secret")
        throw APIError.invalidArgument(`${req.key} is not a secret`);
      if (def.module !== req.caller)
        throw APIError.permissionDenied(`${req.key} is readable by ${def.module} only`);
      return withTenant(await getOrm(), a, async (em) => {
        const [row] = await em.execute<{ ciphertext: string | null }[]>(
          `SELECT ciphertext FROM secret_values WHERE tenant_id = ?::uuid AND key = ?`,
          [fromPublicId("tenant", a.tenantID), def.key],
        );
        if (!row?.ciphertext) return { value: null };
        return { value: await openSecret(em, a.tenantID, def.key, row.ciphertext) };
      });
    }),
);

/*
 * INTEGRATION(042): the first "move" — spec 042's transitional override tables
 * (`flag_overrides_global | _tenant | _user`, and the platform status / release policy rows)
 * become Setting Values. 042's config service calls this once per batch from its migration
 * job (dual-read first, then flip), and `compareLegacy` proves equality per academy per key
 * (spec 049 criterion 9.3). System-only: the tenant arrives in the row because this runs
 * outside any request, the same way tenancy's internal provisioning does.
 */

export interface LegacyOverrideRow {
  /** 042's layer names. */
  layer: "global" | "tenant" | "user";
  /** ten_… (tenant layer). */
  tenantId?: string;
  /** usr_… (user layer). */
  userId?: string;
  /** The Setting Key (`modules.<key>`, `platform.status`, …). */
  key: string;
  value: boolean | string | number | null;
}

function legacyKey(row: LegacyOverrideRow) {
  const def = definitionOf(row.key);
  const scope = row.layer === "global" ? "platform" : row.layer;
  if (!(def.scopes as readonly string[]).includes(scope))
    throw APIError.invalidArgument(`${row.key} cannot be set at the ${scope} scope`);
  if (row.value !== null) {
    const why = checkValue(def, row.value);
    if (why) throw APIError.invalidArgument(`${row.key} ${why}`);
  }
  return { def, scope };
}

/** Copy 042 override rows into Setting Values (idempotent: an equal value is left alone). */
export const importLegacyOverrides = api(
  { expose: false, method: "POST", path: "/internal/settings/import-042" },
  async (req: { rows: LegacyOverrideRow[] }): Promise<{ written: number; unchanged: number }> =>
    guard(async () => {
      if (req.rows.length > 1000) throw APIError.invalidArgument("1000 rows per batch at most");
      for (const r of req.rows) legacyKey(r);
      const orm = await getOrm();
      let written = 0;
      let unchanged = 0;
      for (const row of req.rows) {
        const { scope } = legacyKey(row);
        const value = row.value === null ? null : JSON.stringify(row.value);
        const actor = "system:042-import";
        let seq: number | null = null;
        if (scope === "platform" || scope === "user") {
          seq = await withGlobal(orm, async (em) => {
            const table = scope === "platform" ? "platform_values" : "user_values";
            const where = scope === "platform" ? "key = ?" : "user_id = ?::uuid AND key = ?";
            const args =
              scope === "platform" ? [row.key] : [fromPublicId("user", row.userId ?? ""), row.key];
            const [cur] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
              `SELECT value, cleared, version FROM ${table} WHERE ${where} FOR UPDATE`,
              args,
            );
            if (cur && !cur.cleared && JSON.stringify(cur.value) === value) return null;
            if (!cur && value === null) return null;
            const version = (cur?.version ?? 0) + 1;
            const [out] =
              scope === "platform"
                ? await em.execute<{ seq: string }[]>(
                    `INSERT INTO platform_values (key, value, cleared, enforced, version, seq, updated_by, updated_at)
                     VALUES (?, ?::jsonb, ?, false, ?, nextval('settings_seq'), ?, now())
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
                       version = EXCLUDED.version, seq = EXCLUDED.seq, updated_by = EXCLUDED.updated_by,
                       updated_at = EXCLUDED.updated_at RETURNING seq`,
                    [row.key, value, value === null, version, actor],
                  )
                : await em.execute<{ seq: string }[]>(
                    `INSERT INTO user_values (user_id, key, value, cleared, version, seq, updated_at)
                     VALUES (?::uuid, ?, ?::jsonb, ?, ?, nextval('settings_seq'), now())
                     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, cleared = EXCLUDED.cleared,
                       version = EXCLUDED.version, seq = EXCLUDED.seq, updated_at = EXCLUDED.updated_at
                     RETURNING seq`,
                    [args[0], row.key, value, value === null, version],
                  );
            await em.execute(
              `INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, at)
               VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
              [
                uuidv7(),
                scope,
                scope === "platform" ? "" : args[0],
                row.key,
                cur && !cur.cleared ? JSON.stringify(cur.value) : null,
                value,
                version,
                actor,
              ],
            );
            return Number(out!.seq);
          });
        } else {
          if (!row.tenantId) throw APIError.invalidArgument("tenant rows need tenantId");
          const tenantUuid = fromPublicId("tenant", row.tenantId);
          seq = await withTenant(orm, { tenantID: row.tenantId }, async (em) => {
            const [cur] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
              `SELECT value, cleared, version FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND scope_ref = '' AND key = ?
               FOR UPDATE`,
              [tenantUuid, row.key],
            );
            if (cur && !cur.cleared && JSON.stringify(cur.value) === value) return null;
            if (!cur && value === null) return null;
            const version = (cur?.version ?? 0) + 1;
            const [out] = await em.execute<{ seq: string }[]>(
              `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
                 version, seq, updated_by, updated_at)
               VALUES (?::uuid, 'tenant', '', ?, ?::jsonb, ?, false, ?, nextval('settings_seq'), ?,
                 now())
               ON CONFLICT (tenant_id, scope_kind, scope_ref, key) DO UPDATE SET value = EXCLUDED.value,
                 cleared = EXCLUDED.cleared, version = EXCLUDED.version, seq = EXCLUDED.seq,
                 updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
               RETURNING seq`,
              [tenantUuid, row.key, value, value === null, version, actor],
            );
            await em.execute(
              `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
               VALUES (?::uuid, ?::uuid, 'tenant', '', ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
              [
                uuidv7(),
                tenantUuid,
                row.key,
                cur && !cur.cleared ? JSON.stringify(cur.value) : null,
                value,
                version,
                actor,
              ],
            );
            return Number(out!.seq);
          });
        }
        if (seq === null) {
          unchanged++;
          continue;
        }
        written++;
        await publishChanged({
          version: 1,
          dedupeKey: newPublicId("event"),
          tenantId: scope === "tenant" ? row.tenantId! : null,
          scope: scope as "platform" | "tenant" | "user",
          ref: scope === "user" ? (row.userId ?? null) : null,
          key: row.key,
          seq,
          occurredAt: new Date().toISOString(),
        });
      }
      return { written, unchanged };
    }),
);

/** Rows whose stored Setting Value differs from the legacy value (empty = the move is exact). */
export const compareLegacyOverrides = api(
  { expose: false, method: "POST", path: "/internal/settings/compare-042" },
  async (req: { rows: LegacyOverrideRow[] }): Promise<{ mismatches: LegacyOverrideRow[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const mismatches: LegacyOverrideRow[] = [];
      for (const row of req.rows.slice(0, 1000)) {
        const { scope } = legacyKey(row);
        const want = row.value === null ? null : JSON.stringify(row.value);
        const read = async (): Promise<unknown> => {
          if (scope === "platform")
            return withGlobal(orm, (em) =>
              em.execute<{ value: unknown; cleared: boolean }[]>(
                `SELECT value, cleared FROM platform_values WHERE key = ?`,
                [row.key],
              ),
            );
          if (scope === "user")
            return withGlobal(orm, (em) =>
              em.execute<{ value: unknown; cleared: boolean }[]>(
                `SELECT value, cleared FROM user_values WHERE user_id = ?::uuid AND key = ?`,
                [fromPublicId("user", row.userId ?? ""), row.key],
              ),
            );
          if (!row.tenantId) throw APIError.invalidArgument("tenant rows need tenantId");
          const tenantUuid = fromPublicId("tenant", row.tenantId);
          return withTenant(orm, { tenantID: row.tenantId }, (em) =>
            em.execute<{ value: unknown; cleared: boolean }[]>(
              `SELECT value, cleared FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND scope_ref = '' AND key = ?`,
              [tenantUuid, row.key],
            ),
          );
        };
        const [cur] = (await read()) as { value: unknown; cleared: boolean }[];
        const have = cur && !cur.cleared ? JSON.stringify(cur.value) : null;
        if (have !== want) mismatches.push(row);
      }
      return { mismatches };
    }),
);
