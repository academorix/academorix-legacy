import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { caller, can, requirePermission } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { buildChain, nodesUnder, parseSelector } from "./chain";
import { isOperator } from "./operator";
import { platformHistory } from "./history";
import { getOrm } from "./orm";
import { effectiveSet } from "./read";
import { definitionOf } from "./registry";
import type { EffectiveEntryWire, EffectiveSetWire, ScopeOptionWire } from "./wire";
import { writeValue } from "./write";

/*
 * The settings API (spec 049). Every route is authenticated; tenant, scope and actor come from
 * AuthData. `scope` selects where in the chain to read or write: `tenant` (the academy),
 * `node:<scp_…>` (a branch, team … of the caller's academy — another academy's node answers
 * not_found), `user` (the caller's own), `platform` (operators). A read names a node only inside the
 * caller's grants (any other node answers not_found); a write there needs the key's permission on that
 * node, so a write outside the grants answers permission_denied.
 */

interface EffectiveRequest {
  scope?: Query<"scope">;
  ifNoneMatch?: Header<"If-None-Match">;
}

interface EffectiveResponse extends EffectiveSetWire {
  etagHeader: Header<"ETag">;
  /**
   * `no-store`: a browser (or iOS's URL cache) that kept this response would re-validate it on
   * its own with `If-None-Match`, get the 200 `notModified` answer with no entries and show an
   * empty settings page after a reload. Only a client that holds the set sends the header.
   */
  cacheControl: Header<"Cache-Control">;
  /** True when `If-None-Match` matched: `entries` is empty and the cached set still applies. */
  notModified: boolean;
}

/**
 * The Effective Set for the chain ending at `scope` (default `tenant`), with each key's
 * source, lock, clamp and whether the caller may edit it here. Values only — never UI.
 * `If-None-Match` equal to the current ETag answers `notModified: true` with no entries.
 */
export const effective = api(
  { expose: true, auth: true, method: "GET", path: "/settings/effective" },
  async (req: EffectiveRequest): Promise<EffectiveResponse> =>
    guard(async () => {
      const a = caller();
      const sel = parseSelector(req.scope);
      if (sel.scope === "platform" && !isOperator(a))
        throw coded.permissionDenied(
          "settings_platform_settings_are_for_operators",
          "platform settings are for operators",
        );
      const set = await effectiveSet(a, sel, { withinGrants: true });
      if (req.ifNoneMatch && req.ifNoneMatch === set.etag)
        return {
          ...set,
          entries: [],
          etagHeader: set.etag,
          cacheControl: "no-store",
          notModified: true,
        };
      return { ...set, etagHeader: set.etag, cacheControl: "no-store", notModified: false };
    }),
);

/** One Effective Entry. */
export const effectiveValue = api(
  { expose: true, auth: true, method: "GET", path: "/settings/effective/:key" },
  async (req: { key: string; scope?: Query<"scope"> }): Promise<EffectiveEntryWire> =>
    guard(async () => {
      const a = caller();
      definitionOf(req.key);
      const sel = parseSelector(req.scope);
      if (sel.scope === "platform" && !isOperator(a))
        throw coded.permissionDenied(
          "settings_platform_settings_are_for_operators",
          "platform settings are for operators",
        );
      const set = await effectiveSet(a, sel, { withinGrants: true });
      return set.entries.find((e) => e.key === req.key)!;
    }),
);

interface PutValueRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** platform | tenant | node:<scp_…> | user */
  scope: string;
  key: string;
  /** JSON value of the key's type; a secret's plaintext (write-only). */
  value: unknown;
  /** Lock the value for every lower scope (lockable keys only). */
  enforced?: boolean;
  /** The `rowVersion` the client last saw; a mismatch answers `aborted`. */
  expectedVersion?: number;
  /**
   * Why — required (`ops.reason.*` length) for an operator write: the platform scope, or an
   * operator-only key. Kept with the history and the operator trail; ignored otherwise.
   */
  reason?: string;
}

/**
 * Write one key at one scope. Idempotent; audited (masked); publishes `settings-changed`.
 * An operator write (platform scope / operator-only key) also needs the roster's
 * `platform_config`, a fresh second factor (`operator_step_up_required`: confirm, then send the
 * same request with the same Idempotency-Key) and a `reason`; it lands in the operator trail.
 */
export const putValue = api(
  { expose: true, auth: true, method: "PUT", path: "/settings/values", sensitive: true },
  async (req: PutValueRequest): Promise<EffectiveEntryWire> =>
    guard(async () =>
      writeValue(caller(), {
        scope: req.scope,
        key: req.key,
        value: req.value,
        enforced: req.enforced,
        expectedVersion: req.expectedVersion,
        idempotencyKey: req.idempotencyKey,
        reset: false,
        reason: req.reason,
      }),
    ),
);

interface ResetValueRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  scope: Query<"scope">;
  key: Query<"key">;
  expectedVersion?: Query<number, "expectedVersion">;
}

/**
 * "Reset to inherited": remove the value stored at `scope` (a secret: clear it). Audited. Carries
 * no free text: an operator write (platform scope / operator-only key) needs a reason, and a
 * reason never travels in a query string (URLs reach access logs), so it goes through
 * `resetValueWithReason` below.
 */
export const resetValue = api(
  { expose: true, auth: true, method: "DELETE", path: "/settings/values" },
  async (req: ResetValueRequest): Promise<EffectiveEntryWire> =>
    guard(async () =>
      writeValue(caller(), {
        scope: req.scope,
        key: req.key,
        expectedVersion: req.expectedVersion,
        idempotencyKey: req.idempotencyKey,
        reset: true,
      }),
    ),
);

interface ResetValueWithReasonRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  scope: string;
  key: string;
  expectedVersion?: number;
  /** As for PUT: required for an operator write (`ops.reason.*` length), kept in the history. */
  reason?: string;
}

/**
 * The same reset, with the operator's free-text `reason` in the request body (Encore sends the
 * query string only for a DELETE). An operator write also needs the roster's `platform_config`
 * and a fresh second factor, exactly as `PUT /settings/values`.
 */
export const resetValueWithReason = api(
  { expose: true, auth: true, method: "POST", path: "/settings/values/reset", sensitive: true },
  async (req: ResetValueWithReasonRequest): Promise<EffectiveEntryWire> =>
    guard(async () =>
      writeValue(caller(), {
        scope: req.scope,
        key: req.key,
        expectedVersion: req.expectedVersion,
        idempotencyKey: req.idempotencyKey,
        reset: true,
        reason: req.reason,
      }),
    ),
);

/**
 * The scope switcher: the academy, every node under the caller's grants (root excluded), the
 * caller ("Me"), and the platform for operators. `canEdit` = `settings.tenant.edit` there.
 */
export const scopes = api(
  { expose: true, auth: true, method: "GET", path: "/settings/scopes" },
  async (): Promise<{ items: ScopeOptionWire[] }> =>
    guard(async () => {
      const a = caller();
      const items: ScopeOptionWire[] = [];
      if (isOperator(a))
        items.push({
          kind: "platform",
          selector: "platform",
          id: null,
          name: null,
          type: null,
          path: null,
          depth: 0,
          canEdit: true,
        });
      if (a.tenantID) {
        items.push({
          kind: "tenant",
          selector: "tenant",
          id: null,
          name: null,
          type: null,
          path: null,
          depth: 0,
          canEdit: can(a, "settings.tenant.edit", null),
        });
        for (const n of await nodesUnder(a.tenantID, a.grantedPaths))
          items.push({
            kind: "node",
            selector: `node:${n.id}`,
            id: n.id,
            name: n.name,
            type: n.type,
            path: n.path,
            depth: n.path.split(".").length - 1,
            canEdit: can(a, "settings.tenant.edit", n.path),
          });
      }
      items.push({
        kind: "user",
        selector: "user",
        id: null,
        name: null,
        type: null,
        path: null,
        depth: 0,
        canEdit: true,
      });
      return { items };
    }),
);

export interface HistoryEntryWire {
  /** Masked by sensitivity: a secret reads "set" / "cleared". */
  before: unknown;
  after: unknown;
  version: number;
  /** usr_… */
  actor: string;
  at: string;
  /** The operator's reason (platform scope only; null on rows older than the rule). */
  reason?: string | null;
}

/**
 * A key's change history (newest first, 100): at a tenant or node scope for
 * `settings.tenant.view`; at the platform scope for operators (Operator Flag, second factor, a
 * live operator session), with each change's reason. Values are stored masked by sensitivity.
 */
export const history = api(
  { expose: true, auth: true, method: "GET", path: "/settings/history/:key" },
  async (req: { key: string; scope?: Query<"scope"> }): Promise<{ items: HistoryEntryWire[] }> =>
    guard(async () => {
      const a = caller();
      const def = definitionOf(req.key);
      const sel = parseSelector(req.scope);
      if (sel.scope === "platform") {
        if (!isOperator(a))
          throw coded.permissionDenied(
            "settings_platform_settings_are_for_operators",
            "platform settings are for operators",
          );
        return { items: await platformHistory({ key: def.key, limit: 100 }) };
      }
      if (sel.scope !== "tenant" && sel.scope !== "node")
        throw coded.invalidArgument(
          "settings_history_is_kept_per_academy",
          "history is kept per academy and scope node",
        );
      const chain = await buildChain(a, sel);
      requirePermission(a, "settings.tenant.view", chain.scopePath);
      const ref = sel.scope === "node" ? chain.nodes.at(-1)!.uuid : "";
      // buildChain refused a node outside the caller's academy (not_found); the tenant
      // predicate below is the application layer beside RLS.
      const tenantUuid = fromPublicId("tenant", chain.tenantId!);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ before: unknown; after: unknown; version: number; actor: string; at: Date }[]>(
          `SELECT before, after, version, actor, at FROM value_history
           WHERE tenant_id = ?::uuid AND scope_kind = ? AND scope_ref = ? AND key = ?
           ORDER BY at DESC LIMIT 100`,
          [tenantUuid, sel.scope, ref, def.key],
        ),
      );
      return {
        items: rows.map((r) => ({
          // history rows are stored masked by sensitivity (write.ts)
          before: r.before,
          after: r.after,
          version: r.version,
          actor: r.actor,
          at: new Date(r.at).toISOString(),
        })),
      };
    }),
);
