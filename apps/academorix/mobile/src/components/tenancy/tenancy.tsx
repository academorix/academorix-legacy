import { useLiveInvalidation, useSwitchTenant, useTenancy } from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES } from "@academorix/domain";
import { grantsFromMe, subjectFromMe, tenancyPermissionCheck } from "@academorix/iam";
import { TenantProvider, type ScopeStorage } from "@academorix/tenancy";
import * as SecureStore from "expo-secure-store";
import { useCallback, useMemo, type ReactNode } from "react";

import { dropPendingAppIcon } from "../../functions/app-icon.function";
import { secureKV } from "../../functions/appearance.function";
import { AvatarPageProvider } from "../avatar-page/avatar-page";
import { useSession } from "../session/session";

/*
 * The app's TenantProvider: the tenancy snapshot (active academy, its levels and labels, the
 * part of the tree this person holds grants on), the academy switch through
 * `identity.switchTenant`, and the chosen scope remembered per academy on the device.
 *
 * The tenant never comes from the app: switching sends a hint the server checks against the
 * person's memberships, and every later request carries only the session.
 */

// The product namespace lives here, not in @academorix/tenancy (keeps `academorix.scope.<tenant>`).
const secureKey = (key: string) => `academorix.${key}`.replace(/[^\w.-]/g, "_");
const storage: ScopeStorage = {
  get: (key) => SecureStore.getItemAsync(secureKey(key)).catch(() => null),
  set: (key, value) => {
    const k = secureKey(key);
    return (value ? SecureStore.setItemAsync(k, value) : SecureStore.deleteItemAsync(k)).catch(
      () => undefined,
    );
  },
};

export function AppTenancy({ children }: { children: ReactNode }) {
  const { status, me } = useSession();
  // `useCan(permission, scope)` answered by @academorix/iam over the session's grants
  // (presentation only — the server re-checks every request).
  const can = useMemo(
    () =>
      tenancyPermissionCheck(() =>
        me ? { grants: grantsFromMe(me), subject: subjectFromMe(me) } : null,
      ),
    [me],
  );
  const tenancy = useTenancy(status === "signedIn");
  // Why the snapshot failed and its retry (ACA-2933): until it loads `useCan` answers false, so a
  // gated screen tells a failed read (can't reach, Try again) from a real "no" (role message).
  const refetchTenancy = tenancy.refetch;
  const retryTenancy = useCallback(() => void refetchTenancy(), [refetchTenancy]);
  const switcher = useSwitchTenant();
  return (
    <TenantProvider
      can={can}
      scopeTypes={ACADEMORIX_SCOPE_TYPES}
      snapshot={status === "signedIn" ? tenancy.data : undefined}
      error={status === "signedIn" && tenancy.isError ? tenancy.error : undefined}
      onRetry={retryTenancy}
      storage={storage}
      onSwitchTenant={(tenantId) =>
        switcher.mutateAsync({ tenantId }).then((r) => {
          // A waiting Android icon choice is the previous academy's: not applied in the next one.
          dropPendingAppIcon(secureKV);
          return r;
        })
      }
    >
      <LiveQueries tenantId={status === "signedIn" ? (tenancy.data?.tenant.id ?? null) : null} />
      <AvatarPageProvider active={status === "signedIn" && !!tenancy.data}>
        {children}
      </AvatarPageProvider>
    </TenantProvider>
  );
}

/**
 * Live queries: the signed-in tenant's change feed. Staff hear their scope's records; families
 * hear match and schedule changes for their athletes' teams (row 2.63). Off before a tenant is
 * entered and in fixture builds (no realtime connection).
 */
function LiveQueries({ tenantId }: { tenantId: string | null }) {
  useLiveInvalidation(tenantId);
  return null;
}
