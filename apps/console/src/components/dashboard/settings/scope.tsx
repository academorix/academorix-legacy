import type { AdminStructure, StructureBranch } from "@academorix/api";
import { isWithin, type Id, type Region, type ScopeNode } from "@academorix/domain";
import { useActiveScope, useCan, useTenancyContext } from "@academorix/tenancy";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { useStructure } from "../refine";
import { settingsScopeFor } from "./scope-model";

/*
 * The scope the scope-level settings apply to — an organization or a branch. There is one scope
 * switcher, the one in the header (ACA-2645, AGENTS.md rule 10): settings follow the active scope
 * read through `useActiveScope`, and the server checks it again. No page keeps a picker or a stored
 * choice of its own. The list comes from the structure read model (so only scopes the session can see).
 */

export interface SettingsScope {
  id: Id<"scope">;
  kind: "organization" | "branch";
  name: string;
  /** ltree path — shown as the scope's slug. */
  path: string;
  organizationId: Id<"scope">;
  organizationName: string;
  /** Nearest first (a branch's organization). */
  ancestors: readonly Id<"scope">[];
  branch: StructureBranch | null;
  /** A branch's region; an organization's first branch's region. */
  region: Region | null;
}

interface ScopeState {
  structure: AdminStructure | undefined;
  /** False only while the structure read model is still loading. */
  ready: boolean;
  scopes: readonly SettingsScope[];
  /** The organization or branch of the header's active scope (the academy's first one at "All"). */
  scope: SettingsScope | null;
}

const Ctx = createContext<ScopeState | null>(null);
/** For headers that read the scope when there is one (never throws outside the shell). */
export const SettingsScopeContext = Ctx;

export function scopesOf(s: AdminStructure): SettingsScope[] {
  return s.organizations.flatMap((o) => [
    {
      id: o.organization.scopeId,
      kind: "organization" as const,
      name: o.organization.name,
      path: o.path,
      organizationId: o.organization.scopeId,
      organizationName: o.organization.name,
      ancestors: [],
      branch: null,
      region: o.branches[0]?.region ?? null,
    },
    ...o.branches.map((b) => ({
      id: b.branch.scopeId,
      kind: "branch" as const,
      name: b.branch.name,
      path: b.path,
      organizationId: o.organization.scopeId,
      organizationName: o.organization.name,
      ancestors: [o.organization.scopeId],
      branch: b,
      region: b.region,
    })),
  ]);
}

/**
 * The scopes from the tenancy snapshot (the caller's granted organizations and branches), for
 * someone without `structure.view` — front desk, coaches, medical staff. No region or branch
 * detail: those come from the structure read model only.
 */
export function scopesFromNodes(
  nodes: readonly ScopeNode[],
  grantedPaths: readonly string[],
): SettingsScope[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const orgOf = (n: ScopeNode): ScopeNode | undefined => {
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p;)
      if (p.type === "organization") return p;
      else p = p.parentId ? byId.get(p.parentId) : undefined;
    return undefined;
  };
  return nodes.flatMap((n): SettingsScope[] => {
    if (n.type !== "organization" && n.type !== "branch") return [];
    if (n.status === "archived" || !grantedPaths.some((g) => isWithin(n.path, g))) return [];
    const org = n.type === "organization" ? n : orgOf(n);
    return [
      {
        id: n.id,
        kind: n.type,
        name: n.name,
        path: n.path,
        organizationId: org?.id ?? n.id,
        organizationName: org?.name ?? n.name,
        ancestors: n.type === "branch" && org ? [org.id] : [],
        branch: null,
        region: null,
      },
    ];
  });
}

export function SettingsScopeProvider({ children }: { children: ReactNode }) {
  // Only ask for the structure read model when the server would answer it (rule 5).
  const canReadStructure = useCan("structure.view", null);
  const { model } = useTenancyContext();
  const q = useStructure(canReadStructure);
  const structure = q.data;
  // Settled: loaded, failed (pages render without it), or not the caller's to read.
  const ready = !!model && (!canReadStructure || structure !== undefined || q.isError);
  const { scope: active } = useActiveScope();
  const scopes = useMemo(
    () =>
      structure
        ? scopesOf(structure)
        : canReadStructure || !model
          ? []
          : scopesFromNodes(model.scopes, model.grantedPaths),
    [structure, canReadStructure, model],
  );
  const scope = useMemo(() => settingsScopeFor(scopes, active), [scopes, active]);
  const value = useMemo(
    () => ({ structure, ready, scopes, scope }),
    [structure, ready, scopes, scope],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettingsScope(): ScopeState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSettingsScope must be used inside the settings shell");
  return c;
}
