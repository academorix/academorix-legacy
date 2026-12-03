/**
 * @file step-up-role-act.function.ts
 * @description Purpose: which "Confirm it's you" act a role change is (ACA-3565, CTO ruling 3 Dec).
 * An invite, a staff import, a grant or a custom role's edit that gives admin, or any role or
 * permission that can do an always-asked act (where payouts land, the payroll bank file, closing or
 * handing over the academy, installing an app that changes records, API access, giving roles like
 * these), is the always-asked `privilegedRole` act: asked whatever the academy's "Change someone's
 * role" row says. Every other role change is `roleChange` and follows that row. Making someone an
 * owner stays `ownershipTransfer` (endpoints.ts `requireOwnerChangeProof`).
 * Boundary: pure (no Encore, no I/O), so the rule is unit-tested on its own; the endpoints pass
 * the act to `requireStepUpFor` (platform/service-kit/step-up-policy.ts), which applies the policy
 * flag `security.stepUpPolicy` and the caller rules.
 * Fail closed: a custom role whose permissions are not known, or a role key iam does not know,
 * counts as privileged; a role that holds a permission only under a condition (own teams, ...)
 * counts too (`roleMayHave`).
 * Governing contract: packages/academorix/domain/src/core/platform/step-up-policy.ts.
 */
import {
  STAFF_IMPORT_ROLES,
  validateStaffImport,
  type StepUpAction,
  type StepUpAlwaysAction,
} from "@academorix/domain";
import { fromDomainRole, roleMayHave, type AcademorixPermission } from "@academorix/iam";

import { isCustomRole } from "../../custom_roles/functions/custom-roles-core.function";

/**
 * The permission each always-asked act is guarded by (the endpoint's own permission check). A
 * holder of one of these can do that act, so giving it is `privilegedRole`. `satisfies` keeps the
 * table complete when the catalogue gains an always-asked act.
 */
export const STEP_UP_ALWAYS_PERMISSIONS = {
  payoutBank: ["finance.manage"],
  payrollBankFile: ["payroll.export"],
  closeAcademy: ["settings.ownership.transfer"],
  ownershipTransfer: ["settings.ownership.transfer"],
  appInstall: ["settings.billing.manage"],
  apiAccess: ["settings.tenant.edit"],
  privilegedRole: ["iam.grants.manage"],
} as const satisfies Readonly<Record<StepUpAlwaysAction, readonly AcademorixPermission[]>>;

/** Every permission that can do an always-asked act, once each. */
export const PRIVILEGED_PERMISSIONS: readonly AcademorixPermission[] = [
  ...new Set<AcademorixPermission>(Object.values(STEP_UP_ALWAYS_PERMISSIONS).flat()),
];

/** The roles that are always privileged, whatever the permission table says. */
const PRIVILEGED_ROLES: readonly string[] = ["owner", "admin"];

/** What a role change gives: a role (built-in or `custom:<id>`) or one permission. */
export interface RoleChangeGives {
  role?: string | null;
  permission?: string | null;
  /** A custom role's permissions, when `role` is one and they were read (null: not known). */
  customPermissions?: readonly string[] | null;
}

/** Whether giving this can do an always-asked act (see the header). Pure. */
export function givesPrivilegedReach(g: RoleChangeGives): boolean {
  const privileged = (p: string) => PRIVILEGED_PERMISSIONS.some((x) => x === p);
  if (g.permission && privileged(g.permission)) return true;
  const role = g.role ?? null;
  if (!role) return false;
  if (isCustomRole(role)) return !g.customPermissions || g.customPermissions.some(privileged);
  if (PRIVILEGED_ROLES.includes(role)) return true;
  // A role iam does not know is not given anyway; until it is refused, it asks (fail closed).
  if (fromDomainRole(role) === null) return true;
  return PRIVILEGED_PERMISSIONS.some((p) => roleMayHave(role, p));
}

/** The act a role change asks for: `privilegedRole` (always asked) or `roleChange` (the row). */
export function roleChangeAct(...gives: readonly RoleChangeGives[]): StepUpAction {
  return gives.some(givesPrivilegedReach) ? "privilegedRole" : "roleChange";
}

/**
 * The act a staff file's commit is (importStaffInvites): `privilegedRole` when any row names a
 * role that is admin or can do an always-asked act, else `roleChange`. Every role the file format
 * knows is read (not only the academy's narrower list), so no row is missed.
 */
export function staffImportAct(csv: string): StepUpAction {
  const parsed = validateStaffImport(csv, { roles: STAFF_IMPORT_ROLES, openInvites: [] });
  return roleChangeAct(...parsed.rows.map((r) => ({ role: r.row?.role ?? null })));
}
