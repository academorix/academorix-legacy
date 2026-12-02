import type { Me, Role as DomainRole } from "@academorix/domain";

import type { EvalOptions } from "@academorix/iam-core";
import { createIamAccessControl, type IamAccessControl } from "@academorix/iam-core/refine";
import { academorixIam, type AcademorixGrant } from "../permissions/bound";
import type { AcademorixSubject } from "../permissions/conditions";
import { canOpenConsolePath } from "../console/console-areas";
import { CONSOLE_RESOURCE_POLICIES, consoleAccessMessages } from "../console/console-resources";
import type { AcademorixPermission } from "../permissions/permissions";
import {
  CONSOLE_ROLE_KEYS,
  TEAM_SCOPED_CONSOLE_ROLES,
  type AcademorixRole,
} from "../permissions/roles";

/*
 * Academorix's bound iam: the catalog, the roles and the conditions in one evaluator, plus
 * the glue from today's session model (`Me`, domain `Role`) to grants and subjects.
 */

export { academorixIam, type AcademorixGrant };
export type ConsoleRoleKey = (typeof CONSOLE_ROLE_KEYS)[number];

/** Domain role names → iam role keys (`parent_guardian` is `guardian` here). */
export function fromDomainRole(role: DomainRole | string): AcademorixRole | null {
  const key = role === "parent_guardian" ? "guardian" : role;
  return academorixIam.isRole(key) ? key : null;
}

/** Whether a (domain or iam) role holds a permission unconditionally. */
export function roleCan(
  role: DomainRole | string | null | undefined,
  permission: AcademorixPermission,
) {
  return academorixIam.roleCan(role ? fromDomainRole(role) : null, permission);
}

/** Console roles holding a permission unconditionally, in console-role order. */
export function consoleRolesWith(permission: AcademorixPermission): ConsoleRoleKey[] {
  return academorixIam.rolesWith(permission, { among: CONSOLE_ROLE_KEYS }) as ConsoleRoleKey[];
}

/** Whether a role holds a permission on some grant — conditions (own-teams, …) allowed. */
export function roleMayHave(
  role: DomainRole | string | null | undefined,
  permission: AcademorixPermission,
): boolean {
  const key = role ? fromDomainRole(role) : null;
  return key
    ? academorixIam.rolesWith(permission, { includeConditional: true }).includes(key)
    : false;
}

/** A console role whose access comes from its team grants only (the coach). */
export function isTeamScopedConsoleRole(role: DomainRole | string | null | undefined): boolean {
  const key = role ? fromDomainRole(role) : null;
  return key !== null && (TEAM_SCOPED_CONSOLE_ROLES as readonly string[]).includes(key);
}

/**
 * Whether a console role may open a path (nav, ⌘K and the route gate). A UI mirror of the
 * server's checks: a coach reaches only their areas; every other console role, everything.
 */
export function consoleRoleCanOpen(
  role: DomainRole | string | null | undefined,
  pathname: string,
): boolean {
  return canOpenConsolePath((p) => roleMayHave(role, p), pathname);
}

/** `resolvePermissions(grants, scopePath)` for Academorix grants. */
export function resolvePermissions(
  grants: readonly AcademorixGrant[],
  scopePath: string | null,
  opts?: EvalOptions & { subjectId?: string },
) {
  return academorixIam.resolvePermissions(grants, scopePath, opts);
}

/** `check(subject, relation, object)` against a set of grants. */
export function check(
  grants: readonly AcademorixGrant[],
  subject: AcademorixSubject,
  relation: AcademorixPermission,
  object: Parameters<typeof academorixIam.check>[3],
  opts?: EvalOptions,
) {
  return academorixIam.check(grants, subject, relation, object, opts);
}

/** The explained decision behind `check` (the console's "Explain access" drawer). */
export function explain(
  grants: readonly AcademorixGrant[],
  subject: AcademorixSubject,
  relation: AcademorixPermission,
  object: Parameters<typeof academorixIam.explain>[3],
  opts?: EvalOptions,
) {
  return academorixIam.explain(grants, subject, relation, object, opts);
}

type MeLike = Pick<Me, "user" | "grants" | "consoleRole"> & Partial<Pick<Me, "athleteId">>;

/**
 * The session's grants as iam grants: every scoped grant on `Me`, plus the console role
 * (tenant-wide) when `Me.grants` doesn't already carry it. Expired grants stay in the list
 * — iam skips them and the Access UI can show them.
 */
export function grantsFromMe(me: MeLike | null): AcademorixGrant[] {
  if (!me) return [];
  const out: AcademorixGrant[] = [];
  me.grants.forEach((g, i) => {
    const role = fromDomainRole(g.role);
    if (role)
      out.push({
        id: `me_${i}`,
        subjectId: me.user.id,
        role,
        scopePath: g.scopePath,
        expiresAt: g.expiresAt,
      });
  });
  const console = me.consoleRole ? fromDomainRole(me.consoleRole) : null;
  // A coach's console access is their team grants — never widened to the whole tenant.
  if (console && !isTeamScopedConsoleRole(console) && !out.some((g) => g.role === console)) {
    const root = me.grants.map((g) => g.scopePath.split(".")[0]!).find(Boolean) ?? "root";
    out.push({ id: "me_console", subjectId: me.user.id, role: console, scopePath: root });
  }
  return out;
}

/** The caller as an iam subject (relationship sets come from the server's read models). */
export function subjectFromMe(
  me: Pick<Me, "user"> & Partial<Pick<Me, "athleteId">>,
  relations: Pick<AcademorixSubject, "teamIds" | "childIds"> = {},
): AcademorixSubject {
  return { id: me.user.id, athleteId: me.athleteId ?? null, ...relations };
}

/**
 * The console's Refine access control: the session's grants, checked anywhere-in-scope
 * (list-level buttons), with the console's copy. `moduleLater("M4")` → "Available in M4".
 */
export function createConsoleAccessControl(opts: {
  getMe: () => MeLike | null;
  moduleLater: (module: string) => string;
  /** The active scope, if any (null / absent = anywhere the caller holds a grant). */
  getScopePath?: () => string | null;
  now?: () => Date;
}): IamAccessControl {
  return createIamAccessControl({
    iam: academorixIam,
    resources: CONSOLE_RESOURCE_POLICIES,
    gate: "console.access",
    audience: CONSOLE_ROLE_KEYS,
    messages: consoleAccessMessages(opts.moduleLater),
    context: () => {
      const me = opts.getMe();
      if (!me?.consoleRole) return null;
      return {
        subject: subjectFromMe(me),
        grants: grantsFromMe(me),
        scopePath: opts.getScopePath?.() ?? null,
        ...(opts.now ? { now: opts.now() } : {}),
      };
    },
  });
}

/**
 * A `PermissionCheck` for `@academorix/tenancy`'s TenantProvider: `useCan(permission, scope)`
 * asks iam at the scope's path, or anywhere-in-scope for "All". Unknown keys answer false.
 */
export function tenancyPermissionCheck(
  get: () => {
    grants: readonly AcademorixGrant[];
    subject: AcademorixSubject;
    now?: Date;
  } | null,
) {
  return (permission: string, scope: { path: string } | null): boolean => {
    const ctx = get();
    if (!ctx || !academorixIam.permissions.has(permission)) return false;
    const auth = academorixIam.authorizer(ctx.grants, ctx.now ? { now: ctx.now } : {});
    if (!scope) return auth.canAnywhere(ctx.subject, permission);
    return auth.check(ctx.subject, permission, {
      type: "scope",
      id: scope.path,
      scopePath: scope.path,
    });
  };
}

/**
 * `useCan(permission, scope)` for an app's TenantProvider (ACA-2653 R2, moved from the console so the product apps
 * ask the same way): the console role granted on each path the caller holds, checked at the scope (or anywhere for
 * "All"). A UI mirror of the server, which decides; unknown permissions and a caller with no console role answer
 * false.
 */
export function consoleCan(
  permission: string,
  scope: { path: string } | null,
  model: { consoleRole: string | null | undefined; grantedPaths: readonly string[] },
): boolean {
  const role = model.consoleRole ? fromDomainRole(model.consoleRole) : null;
  const grants: AcademorixGrant[] = role
    ? model.grantedPaths.map((path, i) => ({ id: `g${i}`, subjectId: "me", role, scopePath: path }))
    : [];
  return tenancyPermissionCheck(() => (role ? { grants, subject: { id: "me" } } : null))(
    permission,
    scope,
  );
}

export {
  ACADEMORIX_CONDITIONS,
  type AcademorixCondition,
  type AcademorixObject,
  type AcademorixSubject,
} from "../permissions/conditions";
export {
  CONSOLE_AREAS,
  canOpenConsolePath,
  consoleAreaFor,
  type ConsoleArea,
} from "../console/console-areas";
export { CONSOLE_RESOURCE_POLICIES, consoleAccessMessages } from "../console/console-resources";
export { ACADEMORIX_PERMISSIONS, type AcademorixPermission } from "../permissions/permissions";
export {
  PERMISSION_RISK,
  permissionRisk,
  type PermissionWithRisk,
} from "../permissions/permission-risk";
export {
  isOwnerOnlyPermission,
  isRoleBoundPermission,
  isRoleOnlyPermission,
  OWNER_ONLY_PERMISSIONS,
  ROLE_ONLY_HOLDERS,
  ROLE_ONLY_PERMISSIONS,
} from "../permissions/role-only";
export {
  aboveCeiling,
  API_KEY_GROUPS,
  apiKeyCeiling,
  apiKeyGrants,
  apiKeyGroupId,
  isReadPermission,
  keyAllows,
  validateApiKeyPermissions,
  type ApiKeyLevel,
  type ApiKeyPermissions,
} from "./api-keys";
export {
  ACADEMORIX_ROLES,
  CONSOLE_ROLE_KEYS,
  STAFF_MODE_ROLE_KEYS,
  STAFF_ROLE_KEYS,
  TEAM_SCOPED_CONSOLE_ROLES,
  type AcademorixRole,
} from "../permissions/roles";
