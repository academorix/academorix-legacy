import { useLiveInvalidation, useSwitchTenant, useTenancy } from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES, type ScopeNode } from "@academorix/domain";
import { fromDomainRole, tenancyPermissionCheck, type AcademorixGrant } from "@academorix/iam";
import {
  TenantProvider,
  useActiveScope,
  type PermissionCheck,
  type ScopeStorage,
} from "@academorix/tenancy";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, type ReactNode } from "react";

import { hostTenantHint, setTabAcademy } from "./remote-config";

/*
 * The console's TenantProvider: the tenancy snapshot from `useTenancy()`, the tenant switch
 * through `identity.switchTenant`, the active scope remembered per tenant in localStorage,
 * and `useCan` answered by @academorix/iam.
 *
 * The active scope is also published to `activeScope` (below) so Refine's data provider can
 * filter every list to it without each page passing `meta.scopePath` itself.
 */

// --- the active scope, readable outside React (the data provider) ------------------------
let currentPath: string | null = null;
export const activeScope = {
  path: () => currentPath,
  set(path: string | null) {
    currentPath = path;
  },
};

// Namespaced here, not in @academorix/tenancy: the stored key stays `academorix.scope.<tenant>`
// (named in the privacy notice).
const ns = (key: string) => `academorix.${key}`;
const storage: ScopeStorage = {
  get(key) {
    try {
      return window.localStorage.getItem(ns(key));
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value) window.localStorage.setItem(ns(key), value);
      else window.localStorage.removeItem(ns(key));
    } catch {
      /* storage blocked */
    }
  },
};

/**
 * `useCan(permission, scope)` through iam: the console role granted on each path the caller
 * holds, checked at the scope (or anywhere for "All"). A UI mirror — the server decides.
 */
export const consoleCan: PermissionCheck = (permission, scope, model) => {
  const role = model.consoleRole ? fromDomainRole(model.consoleRole) : null;
  const grants: AcademorixGrant[] = role
    ? model.grantedPaths.map((path, i) => ({ id: `g${i}`, subjectId: "me", role, scopePath: path }))
    : [];
  return tenancyPermissionCheck(() => (role ? { grants, subject: { id: "me" } } : null))(
    permission,
    scope,
  );
};

export function ConsoleTenancy({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const tenancy = useTenancy();
  const switcher = useSwitchTenant();

  const onActiveScopeChange = useCallback(
    (scope: ScopeNode | null) => {
      if (activeScope.path() === (scope?.path ?? null)) return;
      activeScope.set(scope?.path ?? null);
      void qc.invalidateQueries({ queryKey: ["data"] });
    },
    [qc],
  );

  // A new tenant starts at "All" until its remembered scope is restored.
  const tenantId = tenancy.data?.tenant.id;
  useEffect(() => {
    activeScope.set(null);
  }, [tenantId]);
  // Every request of this tab names this tab's academy (CXF-001): another tab's switch moves
  // the shared session, not this tab's reads and writes.
  useEffect(() => {
    if (tenantId) setTabAcademy(tenantId);
  }, [tenantId]);

  // The hint moves first, so the switch's own refetches already read the new academy.
  const switchTenant = useCallback(
    async (id: string) => {
      const before = hostTenantHint();
      setTabAcademy(id);
      try {
        return await switcher.mutateAsync({ tenantId: id });
      } catch (e) {
        setTabAcademy(before);
        throw e;
      }
    },
    [switcher],
  );

  return (
    <TenantProvider
      can={consoleCan}
      error={tenancy.error ?? undefined}
      scopeTypes={ACADEMORIX_SCOPE_TYPES}
      snapshot={tenancy.data}
      storage={storage}
      onActiveScopeChange={onActiveScopeChange}
      onRetry={() => void tenancy.refetch()}
      onSwitchTenant={switchTenant}
    >
      <ScopeSync onChange={onActiveScopeChange} />
      <LiveTables tenantId={tenantId ?? null} />
      {children}
    </TenantProvider>
  );
}

/**
 * Live tables: one change feed for the signed-in tenant; every list built on the
 * `@academorix/api/react` hooks refetches when the server says its records changed. Off in
 * fixture builds (no realtime connection) and before a tenant is entered.
 */
function LiveTables({ tenantId }: { tenantId: string | null }) {
  useLiveInvalidation(tenantId);
  return null;
}

/** Mirrors a scope restored from storage (not a user pick) into `activeScope`. */
function ScopeSync({ onChange }: { onChange: (s: ScopeNode | null) => void }) {
  const { scope } = useActiveScope();
  useEffect(() => onChange(scope), [scope, onChange]);
  return null;
}
