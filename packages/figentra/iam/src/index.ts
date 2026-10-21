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
  ACADEMORIX_CONDITIONS,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  academorixIam,
  check,
  CONSOLE_AREAS,
  CONSOLE_RESOURCE_POLICIES,
  CONSOLE_ROLE_KEYS,
  canOpenConsolePath,
  consoleAreaFor,
  consoleRoleCanOpen,
  consoleAccessMessages,
  consoleRolesWith,
  createConsoleAccessControl,
  explain,
  fromDomainRole,
  grantsFromMe,
  isTeamScopedConsoleRole,
  resolvePermissions,
  roleCan,
  roleMayHave,
  STAFF_MODE_ROLE_KEYS,
  STAFF_ROLE_KEYS,
  subjectFromMe,
  TEAM_SCOPED_CONSOLE_ROLES,
  tenancyPermissionCheck,
  type AcademorixCondition,
  type AcademorixGrant,
  type AcademorixObject,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
  type ConsoleArea,
  type ConsoleRoleKey,
} from "./academorix";
