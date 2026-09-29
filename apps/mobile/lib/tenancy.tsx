import { useSwitchTenant, useTenancy } from "@academorix/api/react";
import { grantsFromMe, subjectFromMe, tenancyPermissionCheck } from "@academorix/iam";
import { TenantProvider, type ScopeStorage } from "@academorix/tenancy";
import * as SecureStore from "expo-secure-store";
import { useMemo, type ReactNode } from "react";

import { useSession } from "./session";

/*
 * The app's TenantProvider: the tenancy snapshot (active academy, its levels and labels, the
 * part of the tree this person holds grants on), the academy switch through
 * `identity.switchTenant`, and the chosen scope remembered per academy on the device.
 *
 * The tenant never comes from the app: switching sends a hint the server checks against the
 * person's memberships, and every later request carries only the session.
 */

const storage: ScopeStorage = {
  get: (key) => SecureStore.getItemAsync(key.replace(/[^\w.-]/g, "_")).catch(() => null),
  set: (key, value) => {
    const k = key.replace(/[^\w.-]/g, "_");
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
  const switcher = useSwitchTenant();
  return (
    <TenantProvider
      can={can}
      snapshot={status === "signedIn" ? tenancy.data : undefined}
      storage={storage}
      onSwitchTenant={(tenantId) => switcher.mutateAsync({ tenantId })}
    >
      {children}
    </TenantProvider>
  );
}
