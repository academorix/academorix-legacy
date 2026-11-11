import { isWithin } from "@academorix/domain";
import { resolvePermissions, type AcademorixPermission } from "@academorix/iam";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import { toIamGrants } from "./grants";

export { toIamGrants };

/** The caller's AuthData; throws unauthenticated when absent (auth: true endpoints never hit that). */
export function caller(): AuthData {
  const a = getAuthData();
  if (!a) throw coded.unauthenticated("sign_in_required", "sign in required");
  return a;
}

/** The caller, who must have entered a tenant. */
export function tenantCaller(): AuthData & { tenantID: string } {
  const a = caller();
  if (!a.tenantID)
    throw coded.failedPrecondition("no_active_tenant", "no active tenant; switch tenant first");
  return a as AuthData & { tenantID: string };
}

/** Whether the caller holds `permission` unconditionally at `scopePath` (null = anywhere). */
export function can(
  a: AuthData,
  permission: AcademorixPermission,
  scopePath: string | null,
): boolean {
  return resolvePermissions(toIamGrants(a), scopePath).has(permission);
}

/** `can`, or `permission_denied`. */
export function requirePermission(
  a: AuthData,
  permission: AcademorixPermission,
  scopePath: string | null,
): void {
  if (!can(a, permission, scopePath))
    throw coded.permissionDenied("missing_permission", `missing permission ${permission}`);
}

/** A client-supplied scope filter is honoured only inside the caller's grants. */
export function scopeWithinGrants(
  a: Pick<AuthData, "grantedPaths">,
  path: string | null | undefined,
) {
  if (!path) return null;
  return a.grantedPaths.some((g) => isWithin(path, g)) ? path : null;
}
