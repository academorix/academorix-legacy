import {
  ACADEMORIX_SCOPE_TYPES,
  BUSINESS_TYPES,
  checkScopePlacement,
  isWithin,
  pathLabels,
  previewScopeLevelChange,
  resolveScopeLevels,
  scopeLabelFromName,
  scopeLabelsFor,
  type BusinessType,
  type Id,
  type ScopeNode,
  type TenantScopeConfig,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "../../../../../../lib/auth-data";
import { consoleRoleOf } from "../../../../../../lib/audit";
import { announce, recordChange } from "../../../../../../lib/realtime/changes";
import { recordChanged } from "../../../../../live/src/infra/topics";
import {
  AccountRow,
  ScopeConfigRow,
  ScopeRow,
  TenantRow,
  type Scope,
  type Tenant,
} from "../../../database/entities/entities";
import { brandColorOf } from "../../brand/functions/brand-color";
import { scopeChanged, type ScopeChangedV1 } from "../../../infra/topics";
import type {
  AccountAcademyWire,
  ScopeLevelChangePreviewWire,
  ScopeNodeWire,
  TenancySnapshotWire,
  TenantMembershipWire,
  TenantScopeConfigWire,
  TenantWire,
} from "../../../../../../lib/contracts/tenancy";
import { coded } from "../../../../../../lib/errors";

/*
 * Tenancy's persistence + orchestration. The rules (placement, level migrations, labels)
 * are @academorix/domain's; this file maps them onto rows. Every function takes an
 * EntityManager already bound to the caller's tenant by withTenant / withScope.
 */

export function nodeWire(n: Scope): ScopeNodeWire {
  return {
    id: n.id,
    tenantId: n.tenantId,
    type: n.type,
    name: n.name,
    path: n.path,
    parentId: n.parentId ?? null,
    status: n.status,
  };
}

function asDomain(n: Scope): ScopeNode {
  return {
    id: n.id as Id<"scope">,
    tenantId: n.tenantId as Id<"tenant">,
    type: n.type,
    name: n.name,
    path: n.path,
    parentId: (n.parentId ?? null) as Id<"scope"> | null,
    status: n.status === "archived" ? "archived" : "active",
  };
}

export function tenantWire(t: Tenant): TenantWire {
  return {
    id: t.id,
    accountId: t.accountId,
    slug: t.slug,
    name: t.name,
    businessType: t.businessType,
    logoUrl: t.logoUrl ?? null,
    brandColor: brandColorOf(t),
    reportingCurrency: t.reportingCurrency,
    sports: t.sports,
    dataRegion: t.dataRegion,
  };
}

export function academyWire(t: Tenant): AccountAcademyWire {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    businessType: t.businessType,
    businessTypeLabel: BUSINESS_TYPES[t.businessType as BusinessType]?.label ?? t.businessType,
    status: t.status,
    brandColor: brandColorOf(t),
    dataRegion: t.dataRegion,
  };
}

export async function loadConfig(em: EntityManager): Promise<TenantScopeConfigWire> {
  const c = await em.findOne(ScopeConfigRow, {});
  if (!c) return { enabled: [...ACADEMORIX_SCOPE_TYPES.keys] };
  return { enabled: [...c.enabled], labels: c.labels };
}

/** The scope config clients render: the business type's level wording under the owner's labels. */
async function typedConfig(em: EntityManager, type: string): Promise<TenantScopeConfigWire> {
  const c = await loadConfig(em);
  return { ...c, labels: scopeLabelsFor(type, c.labels) };
}

export async function liveNodes(em: EntityManager): Promise<Scope[]> {
  return em.find(ScopeRow, { status: { $ne: "archived" } }, { orderBy: { path: "asc" } });
}

/** Every node the caller may see: granted subtrees plus their ancestors. */
export function visibleNodes(nodes: readonly Scope[], grantedPaths: readonly string[]): Scope[] {
  return nodes.filter(
    (n) =>
      grantedPaths.some((p) => isWithin(n.path, p)) ||
      grantedPaths.some((p) => isWithin(p, n.path)),
  );
}

export async function tenantById(em: EntityManager, id: string): Promise<Tenant> {
  const t = await em.findOne(TenantRow, { id: id as never });
  if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  return t;
}

export async function buildSnapshot(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  memberships: { tenantId: string; personas: string[] }[],
): Promise<TenancySnapshotWire> {
  const tenant = await tenantById(em, a.tenantID);
  const account = await em.findOne(AccountRow, { id: tenant.accountId as never });
  const tenants = memberships.length
    ? await em.find(TenantRow, { id: { $in: memberships.map((m) => m.tenantId) as never[] } })
    : [];
  const byId = new Map(tenants.map((t) => [t.id as string, t]));
  const ms: TenantMembershipWire[] = memberships.flatMap((m) => {
    const t = byId.get(m.tenantId);
    return t
      ? [
          {
            tenant: {
              id: t.id,
              name: t.name,
              slug: t.slug,
              logoUrl: t.logoUrl ?? null,
              brandColor: brandColorOf(t),
              dataRegion: t.dataRegion,
            },
            personas: m.personas,
          },
        ]
      : [];
  });
  const nodes = visibleNodes(await liveNodes(em), a.grantedPaths);
  return {
    account: account ? { id: account.id, name: account.name } : null,
    tenant: tenantWire(tenant),
    memberships: ms,
    scopeConfig: await typedConfig(em, tenant.businessType),
    scopes: nodes.map(nodeWire),
    grantedPaths: [...a.grantedPaths],
    consoleRole: consoleRoleOf(a),
    flags: tenant.flags,
  };
}

/** `scope-changed` v1 for one node (published directly, or emitted by a workflow step). */
export function scopeChangedEvent(
  tenantId: string,
  n: Pick<Scope, "id" | "type" | "path">,
  kind: ScopeChangedV1["kind"],
  oldPath: string | null = null,
): ScopeChangedV1 {
  return {
    version: 1,
    tenantId,
    scopeId: n.id,
    kind,
    type: n.type,
    path: n.path,
    oldPath,
    occurredAt: new Date().toISOString(),
  };
}

/** The live-tables notice (ids only) for a node change: structure, regions and teams refetch. */
export function scopeRecordChange(
  tenantId: string,
  n: Pick<Scope, "id" | "type" | "path">,
  kind: ScopeChangedV1["kind"],
) {
  const op = kind === "created" ? "create" : kind === "archived" ? "archive" : "update";
  const resource = n.type === "team" ? "team" : "scope";
  return recordChange(tenantId, n.path, resource, n.id, op);
}

export async function publishScope(
  tenantId: string,
  n: Pick<Scope, "id" | "type" | "path">,
  kind: ScopeChangedV1["kind"],
  oldPath: string | null = null,
): Promise<void> {
  await scopeChanged.publish(scopeChangedEvent(tenantId, n, kind, oldPath));
  await announce(recordChanged.publish(scopeRecordChange(tenantId, n, kind)));
}

function uniqueLabel(nodes: readonly Scope[], parentPath: string, name: string, selfId?: string) {
  const base = scopeLabelFromName(name);
  let label = base;
  for (let i = 2; nodes.some((x) => x.id !== selfId && x.path === `${parentPath}.${label}`); i++)
    label = `${base}_${i}`;
  return label;
}

export interface SaveNodeInput {
  id?: string;
  type: string;
  parentId: string | null;
  name: string;
}

export interface SaveNodeResult {
  node: Scope;
  created: boolean;
  moved: { from: string; to: string } | null;
  renamed: boolean;
}

/**
 * Create (status `provisioning`), rename or move a node. Moving rewrites every path below.
 * A created node is provisioned by a `provision-scope-node` workflow run the caller starts in
 * the same transaction (`startProvisionIn`, workflows.ts): it announces `created`, activates the
 * node and announces `activated` — durably, so a crash between the two can't strand it.
 */
export async function saveNode(
  em: EntityManager,
  tenantId: string,
  input: SaveNodeInput,
): Promise<SaveNodeResult> {
  const name = input.name.trim();
  if (!name) throw coded.invalidArgument("tenancy_give_it_name", "give it a name");
  if (name.length > 80)
    throw coded.invalidArgument("tenancy_80_characters_at_most", "80 characters at most");
  const config = await loadConfig(em);
  const levels = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, config as TenantScopeConfig);
  const nodes = await liveNodes(em);
  const domainNodes = nodes.map(asDomain);
  const now = new Date();

  if (input.id) {
    const node = nodes.find((n) => n.id === input.id);
    if (!node) throw coded.notFound("tenancy_scope_not_found", "scope not found");
    if (node.type !== input.type)
      throw coded.invalidArgument(
        "tenancy_node_level_cannot_change_use_level",
        "a node's level can't change — use the level migration",
      );
    let moved: SaveNodeResult["moved"] = null;
    if ((node.parentId ?? null) !== input.parentId) {
      const issue = checkScopePlacement(domainNodes, levels, {
        type: node.type,
        parentId: input.parentId as Id<"scope"> | null,
        nodeId: node.id as Id<"scope">,
      });
      if (issue) throw coded.failedPrecondition("tenancy_failed_precondition", issue.message);
      const parent = nodes.find((n) => n.id === input.parentId)!;
      const label = uniqueLabel(nodes, parent.path, pathLabels(node.path).at(-1)!, node.id);
      const from = node.path;
      const to = `${parent.path}.${label}`;
      // subpath(path, nlevel(from)) is out of range for the node itself, so it is set directly.
      const tenantUuid = fromPublicId("tenant", tenantId);
      await em.execute(
        `UPDATE scopes SET path = CASE WHEN path = ?::ltree THEN ?::ltree
                                       ELSE ?::ltree || subpath(path, nlevel(?::ltree)) END,
                           updated_at = now()
          WHERE tenant_id = ?::uuid AND path <@ ?::ltree AND status <> 'archived'`,
        [from, to, to, from, tenantUuid, from],
      );
      await em.nativeUpdate(ScopeRow, { id: node.id }, { parentId: parent.id, updatedAt: now });
      moved = { from, to };
    }
    const renamed = node.name !== name;
    if (renamed) await em.nativeUpdate(ScopeRow, { id: node.id }, { name, updatedAt: now });
    em.clear();
    const fresh = await em.findOneOrFail(ScopeRow, { id: node.id });
    return { node: fresh, created: false, moved, renamed };
  }

  const issue = checkScopePlacement(domainNodes, levels, {
    type: input.type,
    parentId: input.parentId as Id<"scope"> | null,
  });
  if (issue) throw coded.failedPrecondition("tenancy_failed_precondition", issue.message);
  let path: string;
  if (input.parentId === null) path = scopeLabelFromName(name);
  else {
    const parent = nodes.find((n) => n.id === input.parentId);
    if (!parent) throw coded.notFound("tenancy_parent_scope_not_found", "parent scope not found");
    path = `${parent.path}.${uniqueLabel(nodes, parent.path, name)}`;
  }
  const node = em.create(ScopeRow, {
    id: newPublicId("scope"),
    tenantId: tenantId as never,
    type: input.type,
    name,
    path,
    parentId: (input.parentId ?? null) as never,
    status: "provisioning",
    createdAt: now,
    updatedAt: now,
  });
  await em.flush();
  return { node, created: true, moved: null, renamed: false };
}

/** provisioning → active. Idempotent. */
export async function activateNode(em: EntityManager, id: string): Promise<Scope | null> {
  await em.nativeUpdate(
    ScopeRow,
    { id: id as never, status: "provisioning" },
    { status: "active", updatedAt: new Date() },
  );
  return em.findOne(ScopeRow, { id: id as never });
}

export interface LevelsPlan {
  preview: ScopeLevelChangePreviewWire;
  apply: () => Promise<{
    created: Scope[];
    moves: { from: string; to: string; node: Scope }[];
    archived: Scope[];
  }>;
}

/** Preview (and, on commit, apply) a change of the levels a tenant uses. */
export async function planLevels(
  em: EntityManager,
  tenantId: string,
  to: TenantScopeConfigWire,
): Promise<LevelsPlan> {
  // A level that doesn't exist is bad input, not a previewable "blocked" plan (api-e2e, ACA-482).
  const unknown = to.enabled.find((k) => !ACADEMORIX_SCOPE_TYPES.has(k));
  if (unknown !== undefined)
    throw coded.invalidArgument("tenancy_unknown_level", `unknown level "${unknown}"`);
  const nodes = await liveNodes(em);
  const preview = previewScopeLevelChange({
    nodes: nodes.map(asDomain),
    set: ACADEMORIX_SCOPE_TYPES,
    to: to as TenantScopeConfig,
    newId: () => newPublicId("scope"),
    defaultName: (level, parent) =>
      parent.parentId === null
        ? `Main ${level.label.toLowerCase()}`
        : `${parent.name} ${level.label.toLowerCase()}`,
  });
  const wire = preview as unknown as ScopeLevelChangePreviewWire;
  return {
    preview: wire,
    apply: async () => {
      if (preview.blocked.length)
        throw coded.failedPrecondition("tenancy_failed_precondition", preview.blocked[0]!);
      const now = new Date();
      const byId = new Map(nodes.map((n) => [n.id as string, n]));
      const archived: Scope[] = [];
      for (const r of preview.removed) {
        const n = byId.get(r.node.id);
        if (!n) continue;
        await em.nativeUpdate(ScopeRow, { id: n.id }, { status: "archived", updatedAt: now });
        archived.push(n);
      }
      // Paths: rewrite bottom-up is unsafe with the live unique index, so park moved nodes first.
      const moves = preview.moves.filter((m) => byId.has(m.nodeId));
      for (const m of moves)
        // Raw SQL bypasses the entity's public-id mapping: the column is the uuid.
        // Bindings follow the placeholders: path, tenant, id.
        await em.execute(`UPDATE scopes SET path = ?::ltree WHERE tenant_id = ?::uuid AND id = ?`, [
          `tmp_${m.nodeId.slice(4)}`,
          fromPublicId("tenant", tenantId),
          fromPublicId("scope", byId.get(m.nodeId)!.id),
        ]);
      const created: Scope[] = [];
      for (const c of preview.created) {
        const row = em.create(ScopeRow, {
          id: c.id,
          tenantId: tenantId as never,
          type: c.type,
          name: c.name,
          path: preview.after.find((x) => x.id === c.id)?.path ?? c.path,
          parentId: (preview.after.find((x) => x.id === c.id)?.parentId ?? c.parentId) as never,
          status: "active",
          createdAt: now,
          updatedAt: now,
        });
        created.push(row);
      }
      await em.flush();
      const out: { from: string; to: string; node: Scope }[] = [];
      for (const m of moves) {
        const n = byId.get(m.nodeId)!;
        await em.nativeUpdate(
          ScopeRow,
          { id: n.id },
          { path: m.toPath, parentId: m.toParentId as never, updatedAt: now },
        );
        out.push({ from: m.fromPath, to: m.toPath, node: { ...n, path: m.toPath } as Scope });
      }
      const enabled = resolveScopeLevels(
        ACADEMORIX_SCOPE_TYPES,
        to as TenantScopeConfig,
      ).enabled.map((l) => l.key as string);
      await em.upsert(ScopeConfigRow, {
        tenantId: tenantId as never,
        enabled,
        labels: to.labels ?? {},
        updatedAt: now,
      });
      return { created, moves: out, archived };
    },
  };
}
