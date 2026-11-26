import { fromDomainRole, tenancyPermissionCheck, type AcademorixGrant } from "@academorix/iam";
import type { PermissionCheck } from "@academorix/tenancy";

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
