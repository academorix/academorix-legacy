import {
  fromPublicId,
  newPublicId,
  toPublicId,
  uuidv7,
  withGlobal,
  withTenant,
} from "@academorix/db";
import { checkValue, maskForAudit, type SettingDefinition } from "@academorix/settings";
import { api, APIError } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { caller, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { publishChanged } from "./audit-publish";
import { parseSelector } from "./chain";
import { getOrm } from "./orm";
import { effectiveSet } from "./read";
import { definitionOf, REGISTRY } from "./registry";
import { openSecret, sealSecret } from "./secrets";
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
  /** ten_… — at most 50 per call. */
  tenantIds: string[];
  /** Public keys only (never pii or secret). */
  keys: string[];
}

export interface TenantValuesResponse {
  tenants: { tenantId: string; values: Record<string, unknown> }[];
}

/**
 * The academy-scope Effective Values of public keys for several academies, for work that runs
 * outside a member's request: identity applying each academy's security policy to a person who
 * belongs to several, and system jobs (crons) of the module that declared the key. The tenant
 * ids come from the calling service (its own memberships or tenant rows), never from a client;
 * pii and secret keys are refused here.
 */
export const tenantValues = api(
  { expose: false, method: "POST", path: "/internal/settings/tenant-values" },
  async (req: TenantValuesRequest): Promise<TenantValuesResponse> =>
    guard(async () => {
      if (req.tenantIds.length > 50)
        throw APIError.invalidArgument("50 academies per call at most");
      const defs = req.keys.map(definitionOf);
      for (const d of defs)
        if (d.sensitivity !== "public")
          throw APIError.invalidArgument(`${d.key} is not a public setting`);
      const tenants: TenantValuesResponse["tenants"] = [];
      for (const tenantId of new Set(req.tenantIds)) {
        // Server-built reader for one academy's tenant scope: no grants, no user values.
        const set = await effectiveSet(systemReader(tenantId), { scope: "tenant" });
        const byKey = new Map(set.entries.map((e) => [e.key, e.value]));
        tenants.push({
          tenantId,
          values: Object.fromEntries(defs.map((d) => [d.key, byKey.get(d.key) ?? d.default])),
        });
      }
      return { tenants };
    }),
);

const SYSTEM_READER = "00000000-0000-7000-8000-000000000000";

/**
 * NOT a person: a synthetic caller (fixed all-zero user id, no grants, no session) built only
 * to run the academy-scope read for `tenantValues`. `method: "bearer"` is there because
 * AuthData has no system method; it never leaves this function — never pass it to audit,
 * authz or any client call, and never treat SYSTEM_READER as a real user.
 */
function systemReader(tenantId: string): AuthData {
  fromPublicId("tenant", tenantId); // a malformed id answers invalid_argument
  return {
    userID: toPublicId("user", SYSTEM_READER),
    displayName: "system",
    personID: null,
    method: "bearer",
    sessionID: null,
    tenantID: tenantId,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion: 0,
  };
}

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
 * A secret's plaintext for a tenant with no member behind the call (a delivery worker, a
 * provider webhook): to the module that declared the key only, for the job's own tenant — never
 * request input. `sensitive` keeps the response out of traces; the plaintext is never logged,
 * audited or put in an event.
 */
export const readTenantSecret = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/settings/read-tenant-secret",
    sensitive: true,
  },
  async (req: {
    caller: string;
    tenantId: string;
    key: string;
  }): Promise<{ value: string | null }> =>
    guard(async () => {
      const def = definitionOf(req.key);
      if (def.sensitivity !== "secret")
        throw APIError.invalidArgument(`${req.key} is not a secret`);
      if (def.module !== req.caller)
        throw APIError.permissionDenied(`${req.key} is readable by ${def.module} only`);
      const tenantUuid = fromPublicId("tenant", req.tenantId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const [row] = await em.execute<{ ciphertext: string | null }[]>(
          `SELECT ciphertext FROM secret_values WHERE tenant_id = ?::uuid AND key = ?`,
          [tenantUuid, def.key],
        );
        if (!row?.ciphertext) return { value: null };
        return { value: await openSecret(em, req.tenantId, def.key, row.ciphertext) };
      });
    }),
);

/**
 * Write a secret for the module that declared it, for the job's or the saving member's own
 * tenant (the tenant is the caller's own, never request input). Two uses:
 *
 *   `overwrite: true`   the module's own editor saved a new value after its own permission check
 *                       and validation (e.g. BYO SMS credentials); `actor` is that member.
 *   `overwrite: false`  the one-time move of a secret the module used to keep in its own table
 *                       (spec 049 task 9): idempotent and never an overwrite — a secret already
 *                       set here wins (it was saved after the move began) and the response says
 *                       so; `actor` is the former writer or `system:<move>`.
 *
 * The value arrives in the body, so `sensitive` keeps it out of traces; it is sealed under the
 * academy's data key and never logged, audited by value or put in an event (history reads
 * "set"). The caller records its own audit.
 */
export const writeTenantSecret = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/settings/write-tenant-secret",
    sensitive: true,
  },
  async (req: {
    caller: string;
    tenantId: string;
    key: string;
    value: string;
    /** `usr_…` of the member (or former writer), else `system:<move>`. */
    actor: string;
    overwrite: boolean;
  }): Promise<{ written: boolean }> =>
    guard(async () => {
      const def = definitionOf(req.key);
      if (def.sensitivity !== "secret")
        throw APIError.invalidArgument(`${req.key} is not a secret`);
      if (def.module !== req.caller)
        throw APIError.permissionDenied(`${req.key} is writable by ${def.module} only`);
      if (!req.value) throw APIError.invalidArgument("a secret cannot be empty");
      const why = checkValue(def, req.value);
      if (why) throw APIError.invalidArgument(`${req.key} ${why}`);
      const tenantUuid = fromPublicId("tenant", req.tenantId);
      const seq = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const [cur] = await em.execute<{ is_set: boolean }[]>(
          `SELECT ciphertext IS NOT NULL AS is_set FROM secret_values
            WHERE tenant_id = ?::uuid AND key = ? FOR UPDATE`,
          [tenantUuid, def.key],
        );
        const wasSet = !!cur?.is_set;
        if (wasSet && !req.overwrite) return null;
        const ciphertext = await sealSecret(em, req.tenantId, def.key, req.value);
        const [out] = await em.execute<{ seq: string }[]>(
          `INSERT INTO secret_values (tenant_id, key, ciphertext, seq, set_by, set_at)
           VALUES (?::uuid, ?, ?, nextval('settings_seq'), ?, now())
           ON CONFLICT (tenant_id, key) DO UPDATE SET ciphertext = EXCLUDED.ciphertext,
             seq = EXCLUDED.seq, set_by = EXCLUDED.set_by, set_at = EXCLUDED.set_at
           RETURNING seq`,
          [tenantUuid, def.key, ciphertext, req.actor],
        );
        await em.execute(
          `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
           VALUES (?::uuid, ?::uuid, 'tenant', '', ?, ?::jsonb, ?::jsonb, 0, ?, now())`,
          [
            uuidv7(),
            tenantUuid,
            def.key,
            wasSet ? JSON.stringify("set") : null,
            JSON.stringify("set"),
            req.actor,
          ],
        );
        return Number(out!.seq);
      });
      if (seq === null) return { written: false };
      await publishChanged({
        version: 1,
        dedupeKey: newPublicId("event"),
        tenantId: req.tenantId,
        scope: "tenant",
        ref: null,
        key: def.key,
        seq,
        occurredAt: new Date().toISOString(),
      });
      return { written: true };
    }),
);

/*
 * The tenant-scope values of one module's keys for a tenant with no member behind the call (a
 * delivery worker, a scheduled send): the academy's stored value, else the platform's, else the
 * default. System-only, like the moves below — the tenant is the job's own, never request input.
 * Plan gates and node / user scopes are not resolved here (there is no member and no chain).
 */
export interface TenantValueWire {
  key: string;
  value: unknown;
  /** Version of the academy's stored row (0 = none). */
  rowVersion: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export const tenantValuesInternal = api(
  { expose: false, method: "POST", path: "/internal/settings/tenant-module-values" },
  async (req: { tenantId: string; prefix: string }): Promise<{ entries: TenantValueWire[] }> =>
    guard(async () => {
      if (!/^[a-z][a-zA-Z0-9]*\.$/.test(req.prefix))
        throw APIError.invalidArgument("prefix must be a module prefix such as `marketing.`");
      const defs = Object.values(REGISTRY).filter((d) => d.key.startsWith(req.prefix));
      const keys = `{${defs.map((d) => d.key).join(",")}}`;
      const orm = await getOrm();
      const platform = await withGlobal(orm, (em) =>
        em.execute<{ key: string; value: unknown }[]>(
          `SELECT key, value FROM platform_values WHERE key = ANY(?::text[]) AND NOT cleared`,
          [keys],
        ),
      );
      const tenant = await withTenant(orm, { tenantID: req.tenantId }, (em) =>
        em.execute<
          {
            key: string;
            value: unknown;
            version: number;
            updated_by: string | null;
            updated_at: Date;
          }[]
        >(
          `SELECT key, value, version, updated_by, updated_at FROM scope_values
            WHERE tenant_id = ?::uuid AND scope_kind = 'tenant' AND scope_ref = ''
              AND key = ANY(?::text[]) AND NOT cleared`,
          [fromPublicId("tenant", req.tenantId), keys],
        ),
      );
      return {
        entries: defs.map((d) => {
          const t = tenant.find((r) => r.key === d.key);
          const p = platform.find((r) => r.key === d.key);
          return {
            key: d.key,
            value: t ? t.value : p ? p.value : d.default,
            rowVersion: t?.version ?? 0,
            updatedBy: t?.updated_by ?? null,
            updatedAt: t ? new Date(t.updated_at).toISOString() : null,
          };
        }),
      };
    }),
);

/**
 * The caller's own stored user-scope values of one module's keys, with when each was last
 * written — for a module that serves a member's preferences with a "saved at" time (identity's
 * appearance: a second device applies a newer saved value). The user is the request's own
 * AuthData, never input; keys the caller never stored are absent; a pii or secret key is refused.
 */
export interface UserValueWire {
  key: string;
  value: unknown;
  updatedAt: string;
}

export const userValuesInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/settings/user-module-values" },
  async (req: { prefix: string }): Promise<{ entries: UserValueWire[] }> =>
    guard(async () => {
      const a = caller();
      if (!/^[a-z][a-zA-Z0-9]*\.$/.test(req.prefix))
        throw APIError.invalidArgument("prefix must be a module prefix such as `appearance.`");
      const defs = Object.values(REGISTRY).filter(
        (d) =>
          d.key.startsWith(req.prefix) &&
          d.sensitivity === "public" &&
          (d.scopes as readonly string[]).includes("user") &&
          !d.perTenantUser,
      );
      if (!defs.length) return { entries: [] };
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ key: string; value: unknown; updated_at: Date }[]>(
          `SELECT key, value, updated_at FROM user_values
            WHERE user_id = ?::uuid AND key = ANY(?::text[]) AND NOT cleared`,
          [fromPublicId("user", a.userID), `{${defs.map((d) => d.key).join(",")}}`],
        ),
      );
      return {
        entries: rows.map((r) => ({
          key: r.key,
          value: r.value,
          updatedAt: new Date(r.updated_at).toISOString(),
        })),
      };
    }),
);

/*
 * Moves into Setting Values: spec 042's transitional override tables
 * (`flag_overrides_global | _tenant | _user`, the platform status / release policy rows) and
 * marketing's former `marketing_settings` rows (marketing/settings.ts moves an academy's row on
 * first read, then writes through here as the member who saved). `compareLegacy` proves
 * equality per academy per key (spec 049 criterion 9.3). System-only: the tenant arrives in the
 * row because this runs outside any request, the same way tenancy's internal provisioning does.
 */

export interface LegacyOverrideRow {
  /** 042's layer names. */
  layer: "global" | "tenant" | "node" | "user";
  /** ten_… (tenant and node layers). */
  tenantId?: string;
  /**
   * scp_… (node layer): a node of `tenantId`, checked by the caller (tenancy owns the tree) —
   * the move never invents a node.
   */
  nodeId?: string;
  /** usr_… (user layer). */
  userId?: string;
  /** The Setting Key (`modules.<key>`, `platform.status`, `marketing.quietHours`, …). */
  key: string;
  /** JSON value of the key's type (null = clear). */
  value: unknown;
}

/**
 * A history column for `value` (JSON text of the key's type, or null): masked by the key's
 * sensitivity exactly as `writeValue` does, so a moved pii value never lands in history raw.
 */
function historyJson(def: SettingDefinition, jsonText: string | null): string | null {
  const masked = maskForAudit(def, jsonText === null ? null : JSON.parse(jsonText));
  return masked === null || masked === undefined ? null : JSON.stringify(masked);
}

function legacyKey(row: LegacyOverrideRow) {
  const def = definitionOf(row.key);
  // A secret is sealed per academy (secrets.ts); this move writes plain values only.
  if (def.sensitivity === "secret")
    throw APIError.invalidArgument(`${row.key} is a secret and cannot be moved this way`);
  const scope = row.layer === "global" ? "platform" : row.layer;
  if (!(def.scopes as readonly string[]).includes(scope))
    throw APIError.invalidArgument(`${row.key} cannot be set at the ${scope} scope`);
  if (row.value !== null) {
    const why = checkValue(def, row.value);
    if (why) throw APIError.invalidArgument(`${row.key} ${why}`);
  }
  return { def, scope };
}

/** The uuid of a node layer row's `nodeId` (a malformed id answers invalid_argument). */
function nodeUuidOf(row: LegacyOverrideRow): string {
  if (!row.nodeId) throw APIError.invalidArgument("node rows need nodeId");
  return fromPublicId("scope", row.nodeId);
}

/**
 * A JSON value as key-sorted text, so two equal objects compare equal whatever order their keys
 * came in (the database stores jsonb, which reorders them).
 */
function canon(x: unknown): string {
  const walk = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(walk)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, val]) => [k, walk(val)]),
          )
        : v;
  return JSON.stringify(walk(x));
}

/** `canon` of a value held as JSON text (null stays null). */
const canonText = (text: string | null): string | null =>
  text === null ? null : canon(JSON.parse(text));

/** A write of `null` is a reset: the row stays as a tombstone. */
const cleared = (jsonText: string | null) => jsonText === null;

/** Copy 042 override rows into Setting Values (idempotent: an equal value is left alone). */
export const importLegacyOverrides = api(
  { expose: false, method: "POST", path: "/internal/settings/import-042" },
  async (req: {
    rows: LegacyOverrideRow[];
    /** Recorded as the writer (`usr_…` or `system:<move>`); default `system:042-import`. */
    actor?: string;
  }): Promise<{ written: number; unchanged: number }> =>
    guard(async () => {
      if (req.rows.length > 1000) throw APIError.invalidArgument("1000 rows per batch at most");
      for (const r of req.rows) legacyKey(r);
      const orm = await getOrm();
      let written = 0;
      let unchanged = 0;
      for (const row of req.rows) {
        const { def, scope } = legacyKey(row);
        const value = row.value === null ? null : JSON.stringify(row.value);
        const actor = req.actor ?? "system:042-import";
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
            if (cur && !cur.cleared && canon(cur.value) === canonText(value)) return null;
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
                historyJson(def, cur && !cur.cleared ? JSON.stringify(cur.value) : null),
                historyJson(def, value),
                version,
                actor,
              ],
            );
            return Number(out!.seq);
          });
        } else {
          if (!row.tenantId) throw APIError.invalidArgument("tenant rows need tenantId");
          const tenantUuid = fromPublicId("tenant", row.tenantId);
          const ref = scope === "node" ? nodeUuidOf(row) : "";
          seq = await withTenant(orm, { tenantID: row.tenantId }, async (em) => {
            const [cur] = await em.execute<{ value: unknown; cleared: boolean; version: number }[]>(
              `SELECT value, cleared, version FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ?
               FOR UPDATE`,
              [tenantUuid, scope, ref, row.key],
            );
            if (cur && !cur.cleared && canon(cur.value) === canonText(value)) return null;
            if (!cur && value === null) return null;
            const version = (cur?.version ?? 0) + 1;
            const [out] = await em.execute<{ seq: string }[]>(
              `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
                 version, seq, updated_by, updated_at)
               VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, false, ?, nextval('settings_seq'), ?,
                 now())
               ON CONFLICT (tenant_id, scope_kind, scope_ref, key) DO UPDATE SET value = EXCLUDED.value,
                 cleared = EXCLUDED.cleared, version = EXCLUDED.version, seq = EXCLUDED.seq,
                 updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
               RETURNING seq`,
              [tenantUuid, scope, ref, row.key, value, cleared(value), version, actor],
            );
            await em.execute(
              `INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())`,
              [
                uuidv7(),
                tenantUuid,
                scope,
                ref,
                row.key,
                historyJson(def, cur && !cur.cleared ? JSON.stringify(cur.value) : null),
                historyJson(def, value),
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
          scope: scope as "platform" | "tenant" | "node" | "user",
          ref:
            scope === "user"
              ? (row.userId ?? null)
              : scope === "node"
                ? (row.nodeId ?? null)
                : null,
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
        const want = row.value === null ? null : canon(row.value);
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
          const ref = scope === "node" ? nodeUuidOf(row) : "";
          return withTenant(orm, { tenantID: row.tenantId }, (em) =>
            em.execute<{ value: unknown; cleared: boolean }[]>(
              `SELECT value, cleared FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ?`,
              [tenantUuid, scope, ref, row.key],
            ),
          );
        };
        const [cur] = (await read()) as { value: unknown; cleared: boolean }[];
        const have = cur && !cur.cleared ? canon(cur.value) : null;
        if (have !== want) mismatches.push(row);
      }
      return { mismatches };
    }),
);
