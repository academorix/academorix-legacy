import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "@academorix/domain";
import { confinedRole, fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { Layer, ScopeRef } from "@academorix/settings";
import type { Transaction } from "encore.dev/storage/sqldb";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenancyDb } from "./db.service";
import { getOrm } from "../../../database/orm";
import {
  layerOf,
  memberChains,
  userLayerOf,
  type MemberChain,
  type SharedChain,
  type ValueRow,
} from "./member-chains";
import { hasPlanGates, REGISTRY } from "./registry.service";
import { coded } from "#lib/errors";

/*
 * The Scope Chain (spec 049): platform → plan → tenant → node ancestors (root → leaf) → user,
 * general to specific, built for one request from AuthData only.
 *
 *   - platform values: global table;
 *   - plan: computed from tenancy's plan record, never stored (2.4);
 *   - tenant, node and per-tenant user values: `scope_values` inside `withTenant` (RLS);
 *   - node ancestry: tenancy's `scopes` ltree, read-only — both layers: every query names the
 *     caller's tenant (from AuthData) explicitly, and the transaction sets `app.tenant_id` and
 *     the confined RLS role, so tenancy's RLS applies too. A node of another academy is
 *     simply not found (2.5);
 *   - user values: the caller's own only (`user_values`, or `scope_values` for keys flagged
 *     `perTenantUser`).
 */

export type Selector =
  | { scope: "platform" }
  | { scope: "tenant" }
  | { scope: "node"; nodeId: string }
  | { scope: "user" };

/** `platform` | `tenant` | `node:<scp_…>` | `user`. */
export function parseSelector(raw: string | undefined): Selector {
  const v = (raw ?? "tenant").trim();
  if (v === "platform" || v === "tenant" || v === "user") return { scope: v };
  if (v.startsWith("node:") && v.length > 5) return { scope: "node", nodeId: v.slice(5) };
  throw coded.invalidArgument(
    "settings_scope_must_be_platform_tenant_node",
    "scope must be platform, tenant, node:<scope id> or user",
  );
}

export interface ChainNode {
  /** scp_… */
  id: string;
  uuid: string;
  path: string;
}

export interface SecretState {
  set: boolean;
  setAt: string | null;
  setBy: string | null;
}

export interface Chain {
  target: ScopeRef;
  layers: Layer[];
  /** Node ancestors (root → leaf) when the target is a node, or the active scope's for `user`. */
  nodes: ChainNode[];
  /** The ltree path permissions are checked at (the node's, else null = anywhere). */
  scopePath: string | null;
  tenantId: string | null;
  plan: { plan: string | null; status: string | null };
  planHas: (gate: string) => boolean;
  secrets: Record<string, SecretState>;
}

const num = (v: string | number) => (typeof v === "number" ? v : Number(v));

/**
 * Enter the caller's tenant on a raw tenancy transaction. `tenancyDb` is Encore's own pool, not
 * the ORM's, so the RLS confinement of `@academorix/db` (rls-role.ts) does not reach it: where
 * the platform role bypasses RLS (Encore's build cluster connects as a superuser) this sets the
 * same confined role transaction-locally. The ORM is initialised first so the role exists.
 */
async function enterTenancy(tx: Transaction, tenantUuid: string): Promise<void> {
  const role = confinedRole(await getOrm());
  if (role) await tx.exec`SELECT set_config('role', ${role}, true)`;
  await tx.exec`SELECT set_config('app.tenant_id', ${tenantUuid}, true)`;
}

/**
 * Node ancestors, root → leaf, read from tenancy's scope tree under the caller's tenant. Both
 * the node and every ancestor must belong to that tenant — decided by the query itself, not
 * only by RLS.
 */
async function ancestors(tenantId: string, where: { nodeUuid?: string; path?: string }) {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const tx = await tenancyDb.begin();
  try {
    await enterTenancy(tx, tenantUuid);
    const out: ChainNode[] = [];
    const rows = where.nodeUuid
      ? tx.query<{ id: string; path: string }>`
          SELECT a.id::text AS id, a.path::text AS path
          FROM scopes n JOIN scopes a ON a.path @> n.path AND a.tenant_id = n.tenant_id
          WHERE n.tenant_id = ${tenantUuid}::uuid AND a.tenant_id = ${tenantUuid}::uuid
            AND n.id = ${where.nodeUuid}::uuid AND n.status <> 'archived' AND a.status <> 'archived'
          ORDER BY nlevel(a.path)`
      : tx.query<{ id: string; path: string }>`
          SELECT a.id::text AS id, a.path::text AS path
          FROM scopes a
          WHERE a.tenant_id = ${tenantUuid}::uuid
            -- Bound as text, then cast: the driver can't send a string as an ltree parameter.
            AND a.path @> ${where.path}::text::ltree AND a.status <> 'archived'
          ORDER BY nlevel(a.path)`;
    for await (const r of rows)
      out.push({ id: toPublicId("scope", r.id), uuid: r.id, path: r.path });
    return out;
  } finally {
    await tx.rollback();
  }
}

/** Nodes of the caller's academy under `paths` (the scope switcher), root excluded. */
export async function nodesUnder(
  tenantId: string,
  paths: readonly string[],
): Promise<{ id: string; type: string; name: string; path: string }[]> {
  if (!paths.length) return [];
  const tenantUuid = fromPublicId("tenant", tenantId);
  const tx = await tenancyDb.begin();
  try {
    await enterTenancy(tx, tenantUuid);
    const out: { id: string; type: string; name: string; path: string }[] = [];
    const rows = tx.query<{ id: string; type: string; name: string; path: string }>`
      SELECT id::text AS id, type, name, path::text AS path
      FROM scopes
      WHERE tenant_id = ${tenantUuid}::uuid AND parent_id IS NOT NULL AND status = 'active'
        AND path <@ ANY(string_to_array(${paths.join(",")}, ',')::ltree[])
      ORDER BY path
      LIMIT 500`;
    for await (const r of rows)
      out.push({ id: toPublicId("scope", r.id), type: r.type, name: r.name, path: r.path });
    return out;
  } finally {
    await tx.rollback();
  }
}

const RANK = (p: string) => ACADEMY_PLAN_IDS.indexOf(p as AcademyPlanId);

/** No plan record (an academy we provisioned) never blocks — the plan-limits rule. */
export function planSatisfies(plan: string | null, gate: string): boolean {
  if (!plan) return true;
  const have = RANK(plan);
  const need = RANK(gate);
  return need < 0 || (have >= 0 && have >= need);
}

async function planOf(
  a: Pick<AuthData, "tenantID">,
): Promise<{ plan: string | null; status: string | null }> {
  if (!a.tenantID || !hasPlanGates()) return { plan: null, status: null };
  try {
    return await tenancy.planLimits();
  } catch {
    return { plan: null, status: null };
  }
}

/** Keys whose user values live per (tenant, user) in `scope_values`. */
const PER_TENANT_USER = { has: (key: string) => !!REGISTRY[key]?.perTenantUser };

export async function buildChain(a: AuthData, sel: Selector): Promise<Chain> {
  if (sel.scope !== "platform" && sel.scope !== "user" && !a.tenantID)
    throw coded.failedPrecondition(
      "settings_no_active_tenant_switch_tenant_first",
      "no active tenant; switch tenant first",
    );
  const tenantId = a.tenantID;
  const userUuid = fromPublicId("user", a.userID);

  let nodes: ChainNode[] = [];
  if (sel.scope === "node") {
    const nodeUuid = fromPublicId("scope", sel.nodeId);
    nodes = await ancestors(tenantId!, { nodeUuid });
    if (!nodes.length || nodes.at(-1)!.uuid !== nodeUuid)
      throw coded.notFound("settings_scope_not_found", "scope not found");
  } else if (sel.scope === "user" && tenantId && a.activeScopePath) {
    nodes = await ancestors(tenantId, { path: a.activeScopePath });
  }

  const orm = await getOrm();
  const platformRows = await withGlobal(orm, (em) =>
    em.execute<ValueRow[]>(
      `SELECT key, value, enforced, cleared, version, seq FROM platform_values`,
    ),
  );
  const layers: Layer[] = [layerOf("platform", null, platformRows)];
  const plan = await planOf(a);
  const secrets: Record<string, SecretState> = {};

  if (sel.scope !== "platform" && tenantId) {
    layers.push({ scope: "plan", ref: plan.plan, values: {}, seq: 0 });
    const nodeRefs = `{${nodes.map((n) => n.uuid).join(",")}}`;
    const tenantUuid = fromPublicId("tenant", tenantId);
    const { scoped, secretRows } = await withTenant(orm, a, async (em) => ({
      scoped: await em.execute<(ValueRow & { scope_kind: string; scope_ref: string })[]>(
        `SELECT scope_kind, scope_ref, key, value, enforced, cleared, version, seq FROM scope_values
         WHERE tenant_id = ?::uuid
           AND (scope_kind = 'tenant'
             OR (scope_kind = 'node' AND scope_ref = ANY(?::text[]))
             OR (scope_kind = 'user' AND scope_ref = ?))`,
        [tenantUuid, nodeRefs, userUuid],
      ),
      secretRows: await em.execute<
        { key: string; is_set: boolean; set_at: Date; set_by: string; seq: string | number }[]
      >(
        `SELECT key, ciphertext IS NOT NULL AS is_set, set_at, set_by, seq FROM secret_values
         WHERE tenant_id = ?::uuid`,
        [tenantUuid],
      ),
    }));
    const tenantLayer = layerOf(
      "tenant",
      null,
      scoped.filter((r) => r.scope_kind === "tenant"),
    );
    for (const s of secretRows) {
      tenantLayer.seq = Math.max(tenantLayer.seq ?? 0, num(s.seq));
      secrets[s.key] = s.is_set
        ? { set: true, setAt: new Date(s.set_at).toISOString(), setBy: s.set_by }
        : { set: false, setAt: null, setBy: null };
    }
    layers.push(tenantLayer);
    for (const n of nodes)
      layers.push(
        layerOf(
          "node",
          n.id,
          scoped.filter((r) => r.scope_kind === "node" && r.scope_ref === n.uuid),
        ),
      );
    if (sel.scope === "user") {
      const own = await withGlobal(orm, (em) =>
        em.execute<ValueRow[]>(
          `SELECT key, value, cleared, version, seq FROM user_values WHERE user_id = ?`,
          [userUuid],
        ),
      );
      layers.push(
        userLayerOf(
          a.userID,
          own,
          scoped.filter((r) => r.scope_kind === "user"),
          PER_TENANT_USER.has,
        ),
      );
    }
  } else if (sel.scope === "user") {
    const own = await withGlobal(orm, (em) =>
      em.execute<ValueRow[]>(
        `SELECT key, value, cleared, version, seq FROM user_values WHERE user_id = ?`,
        [userUuid],
      ),
    );
    layers.push(userLayerOf(a.userID, own, [], PER_TENANT_USER.has));
  }

  const target: ScopeRef =
    sel.scope === "node"
      ? { scope: "node", ref: sel.nodeId }
      : sel.scope === "user"
        ? { scope: "user", ref: a.userID }
        : { scope: sel.scope, ref: null };
  return {
    target,
    layers,
    nodes,
    scopePath: sel.scope === "node" ? nodes.at(-1)!.path : null,
    tenantId,
    plan,
    planHas: (gate) => planSatisfies(plan.plan, gate),
    secrets,
  };
}

/** Rows grouped by a column (a member's uuid). */
function byColumn<R>(rows: readonly R[], col: (r: R) => string): Map<string, R[]> {
  const out = new Map<string, R[]>();
  for (const r of rows) {
    const k = col(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/**
 * The chain of each of these members of the academy, the layers `buildChain` builds for each one
 * read as the system (`authAs({ tenantID, userID })`, `{ scope: "user" }`; no active scope, so no
 * node layers): platform, plan and tenant read once for all of them, every member's own values in
 * one read for the set (member-chains.ts, ACA-2630 r8). `memberDigitsInternal` reads its members
 * this way instead of a whole chain per member.
 *
 * @param tenantId - the caller's academy (`ten_…`, from AuthData).
 * @param userIds - the members (`usr_…`, valid ids).
 * @returns each member's chain, by user id.
 */
export async function buildMemberChains(
  tenantId: string,
  userIds: readonly string[],
): Promise<Map<string, MemberChain>> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const members = [...new Set(userIds)].map((userId) => ({
    userId,
    uuid: fromPublicId("user", userId),
  }));
  const orm = await getOrm();
  const ctx = { tenantID: tenantId };
  const shared = async (): Promise<SharedChain> => {
    const [platformRows, plan, tenantSide] = await Promise.all([
      withGlobal(orm, (em) =>
        em.execute<ValueRow[]>(
          `SELECT key, value, enforced, cleared, version, seq FROM platform_values`,
        ),
      ),
      planOf(ctx),
      withTenant(orm, ctx, async (em) => ({
        tenantRows: await em.execute<ValueRow[]>(
          `SELECT key, value, enforced, cleared, version, seq FROM scope_values
           WHERE tenant_id = ?::uuid AND scope_kind = 'tenant'`,
          [tenantUuid],
        ),
        secretRows: await em.execute<{ seq: string | number }[]>(
          `SELECT seq FROM secret_values WHERE tenant_id = ?::uuid`,
          [tenantUuid],
        ),
      })),
    ]);
    // As `buildChain`: a secret's change moves the tenant layer's sequence too.
    const tenantLayer = layerOf("tenant", null, tenantSide.tenantRows);
    for (const r of tenantSide.secretRows)
      tenantLayer.seq = Math.max(tenantLayer.seq ?? 0, num(r.seq));
    return {
      layers: [
        layerOf("platform", null, platformRows),
        { scope: "plan", ref: plan.plan, values: {}, seq: 0 },
        tenantLayer,
      ],
      planHas: (gate) => planSatisfies(plan.plan, gate),
    };
  };
  return memberChains(
    members,
    {
      shared,
      members: async (uuids) => {
        const list = `{${uuids.join(",")}}`;
        const [own, perTenant] = await Promise.all([
          withGlobal(orm, (em) =>
            em.execute<(ValueRow & { user_id: string })[]>(
              `SELECT user_id::text AS user_id, key, value, cleared, version, seq FROM user_values
               WHERE user_id = ANY(?::uuid[])`,
              [list],
            ),
          ),
          withTenant(orm, ctx, (em) =>
            em.execute<(ValueRow & { scope_ref: string })[]>(
              `SELECT scope_ref, key, value, enforced, cleared, version, seq FROM scope_values
               WHERE tenant_id = ?::uuid AND scope_kind = 'user' AND scope_ref = ANY(?::text[])`,
              [tenantUuid, list],
            ),
          ),
        ]);
        return {
          own: byColumn(own, (r) => r.user_id),
          perTenant: byColumn(perTenant, (r) => r.scope_ref),
        };
      },
    },
    PER_TENANT_USER.has,
  );
}
