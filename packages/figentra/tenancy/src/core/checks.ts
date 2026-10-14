import type { Role } from "@academorix/domain";

import type { PermissionCheck } from "./context";

/**
 * A `PermissionCheck` from a permission → console-roles table: allowed when the caller's role
 * in this tenant is listed and the scope (if any) is one they hold a grant over. A UI mirror
 * of iam — never the authority.
 */
export function roleCheck(table: Readonly<Record<string, readonly Role[]>>): PermissionCheck {
  return (permission, scope, model) => {
    const role = model.consoleRole;
    if (!role || !table[permission]?.includes(role)) return false;
    return scope === null || model.selectable.some((n) => n.id === scope.id);
  };
}
