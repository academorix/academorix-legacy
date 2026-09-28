/*
 * @academorix/iam — the single source of truth for authorization.
 *
 *   "@academorix/iam"          the factory (definePermissions, defineRole, defineConditions,
 *                              createIam) and the Academorix definitions bound to it
 *   "@academorix/iam/react"    IamProvider, useCan, <Can>, useExplain — web and native
 *   "@academorix/iam/refine"   the generic Refine accessControlProvider factory
 *
 * Pure TypeScript: the backend, the console and the app evaluate the same rules. Clients use
 * the answer to hide UI; the server's answer is the authority.
 */

// --- factory ---------------------------------------------------------------------------------
export {
  defineConditions,
  intersects,
  type ConditionSet,
  type ConditionSpec,
  type IamObject,
  type IamSubject,
} from "./core/conditions";
export { covers, grantStatus, type Grant, type GrantStatus } from "./core/grants";
export {
  createIam,
  type Authorizer,
  type EvalOptions,
  type Explanation,
  type GrantEvaluation,
  type GrantOutcome,
  type Iam,
  type IamDefinition,
  type ResolvedPermissions,
} from "./core/iam";
export {
  definePermissions,
  type PermissionCatalog,
  type PermissionInfo,
  type PermissionPattern,
  type PermissionSpec,
} from "./core/permissions";
export {
  defineRole,
  defineRoles,
  type RoleDefinition,
  type RoleEntry,
  type RoleSpec,
} from "./core/roles";

// --- Academorix ------------------------------------------------------------------------------
export {
  ACADEMORIX_CONDITIONS,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  academorixIam,
  check,
  CONSOLE_RESOURCE_POLICIES,
  CONSOLE_ROLE_KEYS,
  consoleAccessMessages,
  consoleRolesWith,
  createConsoleAccessControl,
  explain,
  fromDomainRole,
  grantsFromMe,
  resolvePermissions,
  roleCan,
  STAFF_ROLE_KEYS,
  subjectFromMe,
  tenancyPermissionCheck,
  type AcademorixCondition,
  type AcademorixGrant,
  type AcademorixObject,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
  type ConsoleRoleKey,
} from "./academorix";
