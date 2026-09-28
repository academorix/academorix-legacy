import type { AdminStructure, StructureBranch } from "@academorix/api";
import type { Id, Region } from "@academorix/domain";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useStructure } from "../refine";

/*
 * The scope the scope-level settings apply to — an organization or a branch — picked in
 * the settings sidebar's scope block. Remembered per device; the list comes from the
 * structure read model (so only scopes the session can see).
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
  scopes: readonly SettingsScope[];
  scope: SettingsScope | null;
  setScope(id: string): void;
}

const Ctx = createContext<ScopeState | null>(null);
const KEY = "academorix.settings.scope";

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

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

export function SettingsScopeProvider({ children }: { children: ReactNode }) {
  const structure = useStructure().data;
  const [id, setId] = useState<string | null>(read);
  const scopes = useMemo(() => (structure ? scopesOf(structure) : []), [structure]);
  const scope = scopes.find((s) => s.id === id) ?? scopes[0] ?? null;
  const setScope = useCallback((next: string) => {
    setId(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked */
    }
  }, []);
  const value = useMemo(
    () => ({ structure, scopes, scope, setScope }),
    [structure, scopes, scope, setScope],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettingsScope(): ScopeState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSettingsScope must be used inside the settings shell");
  return c;
}
