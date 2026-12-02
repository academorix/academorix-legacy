import { stableErrorCode } from "@academorix/api";
import { useLiveInvalidation, useMe, useSwitchTenant, useTenancy } from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES, type ScopeNode } from "@academorix/domain";
import { TenantProvider, useActiveScope, type ScopeStorage } from "@academorix/tenancy";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, type ReactNode } from "react";

import { consoleCan } from "../../functions/console-can.function";
import { realmSignInUrl } from "../../functions/workspace-host.function";

/*
 * The console's TenantProvider: the tenancy snapshot from `useTenancy()`, the tenant switch
 * through `identity.switchTenant`, the active scope remembered per tenant in localStorage,
 * and `useCan` answered by `consoleCan` (console-can.ts, through @academorix/iam).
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
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new tenant is the trigger
  }, [tenantId]);

  return (
    <TenantProvider
      can={consoleCan}
      error={tenancy.error ?? undefined}
      scopeTypes={ACADEMORIX_SCOPE_TYPES}
      snapshot={tenancy.data}
      storage={storage}
      onActiveScopeChange={onActiveScopeChange}
      onRetry={() => void tenancy.refetch()}
      onSwitchTenant={async (id) => {
        try {
          return await switcher.mutateAsync({ tenantId: id });
        } catch (e) {
          // ACA-2778: the academy asks this session to sign in its own way first: its sign-in.
          if (stableErrorCode(e) === "identity_realm_sign_in_required") {
            const slug =
              tenancy.data?.memberships.find((m) => m.tenant.id === id)?.tenant.slug ?? null;
            window.location.assign(realmSignInUrl({ kind: "academy", slug }));
          }
          throw e;
        }
      }}
    >
      <RealmSignInRedirect />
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

/**
 * ACA-2778: the realm in use (the active academy, or its organization) doesn't accept how this
 * session signed in. The server has already withheld the academy (`me.realmSignIn`); this sends the
 * person to that realm's sign-in. Never on a sign-in page itself.
 */
function RealmSignInRedirect() {
  const realm = useMe().data?.realmSignIn ?? null;
  const target = realm ? realmSignInUrl(realm) : null;
  useEffect(() => {
    if (target && !window.location.pathname.startsWith("/sign-in")) window.location.assign(target);
  }, [target]);
  return null;
}
