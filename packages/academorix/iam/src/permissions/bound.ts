import type { Grant as CoreGrant } from "@academorix/iam-core";
import { createIam } from "@academorix/iam-core";
import { ACADEMORIX_CONDITIONS, type AcademorixCondition } from "./conditions";
import { ACADEMORIX_PERMISSIONS, type AcademorixPermission } from "./permissions";
import { ACADEMORIX_ROLES, type AcademorixRole } from "./roles";

/* Academorix's bound iam: the catalog, the roles and the conditions in one evaluator. */

export const academorixIam = createIam({
  permissions: ACADEMORIX_PERMISSIONS,
  roles: ACADEMORIX_ROLES,
  conditions: ACADEMORIX_CONDITIONS,
});

export type AcademorixGrant = CoreGrant<AcademorixRole, AcademorixPermission, AcademorixCondition>;
