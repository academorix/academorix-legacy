import { roleCan } from "@academorix/iam";
import {
  ACADEMORIX_SCOPE_PRESETS,
  ACADEMORIX_SCOPE_TYPES,
  ancestors,
  checkScopePlacement,
  isWithin,
  pathLabels,
  previewScopeLevelChange,
  rebasePath,
  resolveScopeLevels,
  scopeLabelFromName,
  type Account,
  type Grant,
  type Id,
  type Persona,
  type Role,
  type ScopeLabelOverride,
  type ScopeNode,
  type StructureTerminology,
  type Tenant,
  type TenantMembership,
  type TenantScopeConfig,
  type User,
} from "@academorix/domain";

import { ApiError } from "../errors";
import type { TenancyApi, TenancySnapshot } from "../tenancy";
import { assertPlanRoom } from "./signup";
import type { World } from "./world";

/*
 * Account → Tenant(s) → scope tree, for the fixture adapter.
 *
 *   acc_elite_group  "Elite Group" owns two academies (hard separation, no shared data):
 *     ten_elite      Elite Sports Academy — academy → organization → branch → team
 *                    (its tree is `world.scopes`, built in world.ts)
 *     ten_ace        Ace Tennis Club — academy → team only (no branches), "Squad" labels
 *
 * Only Elite has full module data (athletes, events, invoices…). Switching to Ace changes the
 * tenancy context — branding, levels, labels, tree, grants — which is what the switchers and
 * TenantProvider consume.
 */

export interface TenantMembershipRecord {
  userId: Id<"user">;
  tenantId: Id<"tenant">;
  personas: readonly Persona[];
  consoleRole: Role | null;
  /** Grants in this tenant. Elite's are derived from staff/guardian rows instead. */
  grants: readonly Grant[];
}

export interface TenancyFixture {
  accounts: Account[];
  /** Every tenant, Elite first. */
  tenants: Tenant[];
  /** tenantId → the tenant's scope tree (Elite's is `world.scopes`, shared by reference). */
  trees: Map<string, ScopeNode[]>;
  /** tenantId → the levels it uses and its label overrides. */
  scopeConfigs: Map<string, TenantScopeConfig>;
  /** Memberships beyond Elite (Elite's come from the world's personas / console roles). */
  memberships: TenantMembershipRecord[];
  /** tenantId → flags/entitlements. */
  flags: Map<string, Readonly<Record<string, boolean>>>;
}

export function buildTenancy(elite: Tenant, eliteScopes: ScopeNode[]): TenancyFixture {
  const ace: Tenant = {
    id: "ten_ace",
    accountId: "acc_elite_group",
    slug: "ace",
    name: "Ace Tennis Club",
    businessType: "club",
    logoUrl: null,
    brandColor: "#7A3FD1",
    reportingCurrency: "AED",
    sports: [{ sportKey: "tennis", enabled: true }],
  };
  const aceScopes: ScopeNode[] = [
    {
      id: "scp_ace",
      tenantId: "ten_ace",
      type: "academy",
      name: "Ace Tennis Club",
      path: "ace",
      parentId: null,
      status: "active",
    },
    {
      id: "scp_ace_mini",
      tenantId: "ten_ace",
      type: "team",
      name: "Mini tennis",
      path: "ace.mini",
      parentId: "scp_ace",
      status: "active",
    },
    {
      id: "scp_ace_perf",
      tenantId: "ten_ace",
      type: "team",
      name: "Performance squad",
      path: "ace.performance",
      parentId: "scp_ace",
      status: "active",
    },
    {
      id: "scp_ace_adults",
      tenantId: "ten_ace",
      type: "team",
      name: "Adult cardio",
      path: "ace.adults",
      parentId: "scp_ace",
      status: "active",
    },
  ];
  const grant = (role: Role, scopePath: string): Grant => ({ role, scopePath, expiresAt: null });

  return {
    accounts: [{ id: "acc_elite_group", name: "Elite Group", tenantIds: [elite.id, ace.id] }],
    tenants: [elite, ace],
    trees: new Map([
      [elite.id, eliteScopes],
      [ace.id, aceScopes],
    ]),
    scopeConfigs: new Map<string, TenantScopeConfig>([
      [elite.id, { enabled: ACADEMORIX_SCOPE_PRESETS.chain.enabled }],
      [
        ace.id,
        {
          enabled: ACADEMORIX_SCOPE_PRESETS.single.enabled,
          labels: { team: { label: "Squad", pluralLabel: "Squads" } },
        },
      ],
    ]),
    memberships: [
      // The account owner runs both academies.
      {
        userId: "usr_reem",
        tenantId: ace.id,
        personas: [],
        consoleRole: "owner",
        grants: [grant("owner", "ace")],
      },
      // A parent with a child at each academy.
      {
        userId: "usr_sara",
        tenantId: ace.id,
        personas: ["family"],
        consoleRole: null,
        grants: [grant("parent_guardian", "ace")],
      },
      // A coach who works at both.
      {
        userId: "usr_daniel",
        tenantId: ace.id,
        personas: ["coach"],
        consoleRole: null,
        grants: [grant("coach", "ace.mini"), grant("head_coach", "ace.performance")],
      },
    ],
    flags: new Map([
      [elite.id, { multiBranch: true, aiPreview: true, onlinePayments: true }],
      [ace.id, { multiBranch: false, aiPreview: false, onlinePayments: false }],
    ]),
  };
}

// ---------------------------------------------------------------------------------------------
// The tenancy module of the fixture client.

export interface TenancyModuleContext {
  world: World;
  currentUser(): User;
  run<T>(fn: () => T): Promise<T>;
  idempotent<T>(method: string, key: string, fn: () => T): Promise<T>;
  /** Elite membership, derived from the world's staff / guardian / console rows. */
  elite: {
    personas(u: User): Persona[];
    consoleRole(u: User): Role | null;
    grants(u: User): Grant[];
  };
}

export function tenancyModule(ctx: TenancyModuleContext) {
  const { world, currentUser, run, idempotent } = ctx;
  const t = world.tenancy;
  /** userId → the session's active tenant. */
  const active = new Map<string, string>();

  interface Resolved {
    tenant: Tenant;
    personas: readonly Persona[];
    consoleRole: Role | null;
    grants: readonly Grant[];
  }

  const membershipsOf = (u: User): Resolved[] => {
    const out: Resolved[] = [];
    const elite = t.tenants[0]!;
    const personas = ctx.elite.personas(u);
    const role = ctx.elite.consoleRole(u);
    if (personas.length || role)
      out.push({ tenant: elite, personas, consoleRole: role, grants: ctx.elite.grants(u) });
    for (const m of t.memberships.filter((x) => x.userId === u.id)) {
      const tenant = t.tenants.find((x) => x.id === m.tenantId);
      if (tenant)
        out.push({ tenant, personas: m.personas, consoleRole: m.consoleRole, grants: m.grants });
    }
    return out;
  };

  /** The session's tenant — always one the user belongs to. */
  const activeOf = (u: User): Resolved => {
    const all = membershipsOf(u);
    if (!all.length) throw new ApiError("permission_denied", "This account belongs to no academy");
    return all.find((m) => m.tenant.id === active.get(u.id)) ?? all[0]!;
  };

  const treeOf = (tenantId: string): ScopeNode[] => {
    const tree = t.trees.get(tenantId);
    if (!tree) throw new ApiError("not_found", "Academy not found");
    return tree;
  };
  const configOf = (tenantId: string): TenantScopeConfig =>
    t.scopeConfigs.get(tenantId) ?? { enabled: ACADEMORIX_SCOPE_TYPES.keys };
  const levelsOf = (tenantId: string) =>
    resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, configOf(tenantId));

  const snapshot = (u: User): TenancySnapshot => {
    const m = activeOf(u);
    const paths = [...new Set(m.grants.map((g) => g.scopePath))];
    const tree = treeOf(m.tenant.id);
    const visible = tree.filter(
      (n) => paths.some((p) => isWithin(n.path, p)) || paths.some((p) => isWithin(p, n.path)),
    );
    const account = t.accounts.find((a) => a.id === m.tenant.accountId) ?? null;
    return {
      account: account ? { id: account.id, name: account.name } : null,
      tenant: m.tenant,
      memberships: membershipsOf(u).map((x) => ({
        tenant: {
          id: x.tenant.id,
          name: x.tenant.name,
          slug: x.tenant.slug,
          logoUrl: x.tenant.logoUrl,
          brandColor: x.tenant.brandColor,
        },
        personas: x.personas,
      })),
      scopeConfig: configOf(m.tenant.id),
      scopes: visible,
      grantedPaths: paths,
      consoleRole: m.consoleRole,
      flags: t.flags.get(m.tenant.id) ?? {},
    };
  };

  const requireStructureAdmin = (u: User): Resolved => {
    const m = activeOf(u);
    if (!roleCan(m.consoleRole, "structure.edit"))
      throw new ApiError("permission_denied", "Only owners and admins can change the structure");
    return m;
  };

  /** Keep Elite's module records (teams, branches, organizations) in step with the tree. */
  const syncRecords = (tenantId: string) => {
    if (tenantId !== world.tenant.id) return;
    const byId = new Map(world.scopes.map((n) => [n.id as string, n]));
    for (const team of world.teams) {
      const n = byId.get(team.scopeId);
      if (!n) continue;
      team.scopePath = n.path;
      const parent = n.parentId ? byId.get(n.parentId) : undefined;
      if (parent?.type === "branch") team.branchScopeId = parent.id;
    }
    for (const b of world.branches) {
      const n = byId.get(b.scopeId);
      if (!n) continue;
      b.name = n.name;
      const org = ancestors(world.scopes, n.id).find((a) => a.type === "organization");
      if (org) b.organizationScopeId = org.id;
    }
    for (const o of world.organizations) {
      const n = byId.get(o.scopeId);
      if (n) o.name = n.name;
    }
  };

  const uniqueLabel = (
    tree: readonly ScopeNode[],
    parentPathValue: string,
    name: string,
    selfId?: string,
  ) => {
    const base = scopeLabelFromName(name);
    let label = base;
    for (
      let i = 2;
      tree.some((x) => x.id !== selfId && x.path === `${parentPathValue}.${label}`);
      i++
    )
      label = `${base}_${i}`;
    return label;
  };

  const methods: TenancyApi = {
    tenancy: () => run(() => snapshot(currentUser())),

    switchTenant: (input) =>
      idempotent("switchTenant", input.idempotencyKey, () => {
        const u = currentUser();
        // The id is only a hint: it must name one of the caller's memberships.
        const m = membershipsOf(u).find((x) => x.tenant.id === input.tenantId);
        if (!m) throw new ApiError("not_found", "Academy not found");
        active.set(u.id, m.tenant.id);
        return snapshot(u);
      }),

    saveScopeNode: (input) =>
      idempotent("saveScopeNode", input.idempotencyKey, () => {
        const u = currentUser();
        const m = requireStructureAdmin(u);
        const tree = treeOf(m.tenant.id);
        const levels = levelsOf(m.tenant.id);
        const name = input.name.trim();
        if (!name) throw new ApiError("invalid_argument", "Give it a name");
        if (name.length > 80) throw new ApiError("invalid_argument", "80 characters at most");

        if (input.id) {
          const node = tree.find((n) => n.id === input.id);
          if (!node) throw new ApiError("not_found", "Scope not found");
          if (node.type !== input.type)
            throw new ApiError(
              "invalid_argument",
              "A node's level can't change — use the level migration",
            );
          if (node.parentId !== input.parentId) {
            const issue = checkScopePlacement(tree, levels, {
              type: node.type,
              parentId: input.parentId,
              nodeId: node.id,
            });
            if (issue) throw new ApiError("failed_precondition", issue.message);
            const parent = tree.find((n) => n.id === input.parentId)!;
            const label = uniqueLabel(tree, parent.path, pathLabels(node.path).at(-1)!, node.id);
            const from = node.path;
            const to = `${parent.path}.${label}`;
            for (const d of tree) if (isWithin(d.path, from)) d.path = rebasePath(d.path, from, to);
            node.parentId = parent.id;
          }
          node.name = name;
          syncRecords(m.tenant.id);
          return { ...node };
        }

        const issue = checkScopePlacement(tree, levels, {
          type: input.type,
          parentId: input.parentId,
        });
        if (issue) throw new ApiError("failed_precondition", issue.message);
        if (input.type === "branch" && m.tenant.id === world.tenant.id)
          assertPlanRoom(
            world,
            "branches",
            tree.filter((n) => n.type === "branch" && n.status !== "archived").length,
          );
        const parent = tree.find((n) => n.id === input.parentId)!;
        const label = uniqueLabel(tree, parent.path, name);
        let id = `scp_${label}` as Id<"scope">;
        for (
          let i = 2;
          tree.some((n) => n.id === id) || [...t.trees.values()].flat().some((n) => n.id === id);
          i++
        )
          id = `scp_${label}_${i}` as Id<"scope">;
        const node: ScopeNode = {
          id,
          tenantId: m.tenant.id,
          type: input.type,
          name,
          path: `${parent.path}.${label}`,
          parentId: parent.id,
          status: "active",
        };
        tree.push(node);
        if (m.tenant.id === world.tenant.id) {
          if (node.type === "organization")
            world.organizations.push({ scopeId: id, name, isDefault: false, brandColor: null });
          if (node.type === "branch") {
            const org =
              ancestors(tree, id).find((a) => a.type === "organization")?.id ??
              world.organizations.find((o) => o.isDefault)!.scopeId;
            world.branches.push({
              scopeId: id,
              organizationScopeId: org,
              regionId: world.regions[0]!.id,
              name,
              address: "",
              city: "",
              sports: [],
              capacity: null,
              facilities: [],
            });
          }
        }
        return { ...node };
      }),

    setScopeLevels: (input) =>
      idempotent("setScopeLevels", input.idempotencyKey, () => {
        const u = currentUser();
        const m = requireStructureAdmin(u);
        const tree = treeOf(m.tenant.id);
        const preview = previewScopeLevelChange({
          nodes: tree,
          set: ACADEMORIX_SCOPE_TYPES,
          to: input.config,
          newId: (type, parent, n) =>
            `scp_${parent.path.replace(/\./g, "_")}_${type}_${n}` as Id<"scope">,
          // "Main branch" under the academy; "Elite Sport region" under an organization.
          defaultName: (level, parent) =>
            parent.parentId === null
              ? `Main ${level.label.toLowerCase()}`
              : `${parent.name} ${level.label.toLowerCase()}`,
        });
        if (m.tenant.id === world.tenant.id) {
          // Records that can't re-home automatically block the change until they are moved.
          for (const r of preview.removed) {
            const seasons = world.seasons.filter((s) => s.organizationScopeId === r.node.id).length;
            if (seasons)
              preview.blocked.push(
                `${r.node.name} owns ${seasons} season${seasons === 1 ? "" : "s"} — move them first.`,
              );
            if (world.branches.some((b) => b.scopeId === r.node.id))
              preview.blocked.push(
                `${r.node.name} is a venue with teams and facilities — archive or move it first.`,
              );
          }
        }
        if (input.dryRun) return { preview, applied: false, snapshot: snapshot(u) };
        if (preview.blocked.length) throw new ApiError("failed_precondition", preview.blocked[0]!);
        tree.splice(0, tree.length, ...preview.after);
        t.scopeConfigs.set(m.tenant.id, {
          enabled: resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, input.config).enabled.map(
            (l) => l.key,
          ),
          labels: input.config.labels,
        });
        if (m.tenant.id === world.tenant.id)
          for (const c of preview.created)
            if (c.type === "organization")
              world.organizations.push({
                scopeId: c.id,
                name: c.name,
                isDefault: false,
                brandColor: null,
              });
        syncRecords(m.tenant.id);
        return { preview, applied: true, snapshot: snapshot(u) };
      }),
  };

  return {
    methods,
    /** For `me()`: every membership and the session's active tenant id. */
    memberships: (u: User): TenantMembership[] => snapshot(u).memberships.slice(),
    activeTenantId: (u: User): Id<"tenant"> => activeOf(u).tenant.id,
    /** The session's tenant and the caller's console role in it (settings, account). */
    active: (u: User): { tenant: Tenant; consoleRole: Role | null } => {
      const m = activeOf(u);
      return { tenant: m.tenant, consoleRole: m.consoleRole };
    },
    reset: (u: User) => active.delete(u.id),
  };
}

/** The console's structure words with the tenant's renamed levels applied. */
export function levelTerminology(
  base: StructureTerminology,
  labels: Readonly<Record<string, ScopeLabelOverride>> | undefined,
): StructureTerminology {
  if (!labels) return base;
  return {
    ...base,
    organization: labels.organization?.label ?? base.organization,
    branch: labels.branch?.label ?? base.branch,
    branches: labels.branch?.pluralLabel ?? labels.branch?.label ?? base.branches,
    team: labels.team?.label ?? base.team,
    teams: labels.team?.pluralLabel ?? labels.team?.label ?? base.teams,
  };
}
