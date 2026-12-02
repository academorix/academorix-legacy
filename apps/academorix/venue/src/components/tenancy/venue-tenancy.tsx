import { useLiveInvalidation, useTenancy } from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES, type ScopeNode } from "@academorix/domain";
import { consoleCan } from "@academorix/iam";
import { activeScope, TenantLabels, TenantProvider, useActiveScope } from "@academorix/tenancy";
import { browserScopeStorage } from "@academorix/tenancy/web";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, type ReactNode } from "react";

/*
 * Venue's TenantProvider (AGENTS rule 10): the tenancy snapshot from the session (`useTenancy()`), the active scope
 * remembered per academy in localStorage (the console's key, so one choice serves both apps), and `useCan` answered
 * by iam's `consoleCan`, a mirror of the server, which decides. The tenant is never chosen here: the host's academy
 * is a hint the server checks against the caller's memberships; switching academy is the console's. The active
 * scope is a view filter published to `activeScope`, so the API client sends it as `X-Scope-Path`; the server honours
 * it only inside the caller's grants.
 */
export function VenueTenancy({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const tenancy = useTenancy();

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
      storage={browserScopeStorage}
      onActiveScopeChange={onActiveScopeChange}
      onRetry={() => void tenancy.refetch()}
    >
      <ScopeSync onChange={onActiveScopeChange} />
      <LiveTables tenantId={tenantId ?? null} />
      <TenantLabels>{children}</TenantLabels>
    </TenantProvider>
  );
}

/** One change feed for the signed-in tenant: every list built on the API hooks refetches when the server says its records changed. */
function LiveTables({ tenantId }: { tenantId: string | null }) {
  useLiveInvalidation(tenantId);
  return null;
}

/** Mirrors a scope restored from storage (not a person's pick) into `activeScope`. */
function ScopeSync({ onChange }: { onChange: (s: ScopeNode | null) => void }) {
  const { scope } = useActiveScope();
  useEffect(() => onChange(scope), [scope, onChange]);
  return null;
}
