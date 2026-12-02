/*
 * @academorix/iam — Academorix's authorization: the catalog, the roles, the conditions and the
 * console's resource map, bound to the product-free factory in @academorix/iam-core.
 *
 *   "@academorix/iam"          the factory (re-exported) and the Academorix definitions bound to it
 *   "@academorix/iam/react"    IamProvider, useCan, <Can>, useExplain — web and native
 *   "@academorix/iam/refine"   the generic Refine accessControlProvider factory
 *
 * Pure TypeScript: the backend, the console and the app evaluate the same rules. Clients use
 * the answer to hide UI; the server's answer is the authority.
 */

// --- factory (@academorix/iam-core) ------------------------------------------------------------
export {
  covers,
  createIam,
  defineConditions,
  definePermissions,
  defineRole,
  defineRoles,
  grantStatus,
  intersects,
  type Authorizer,
  type ConditionSet,
  type ConditionSpec,
  type EvalOptions,
  type Explanation,
  type Grant,
  type GrantEvaluation,
  type GrantOutcome,
  type GrantStatus,
  type Iam,
  type IamDefinition,
  type IamObject,
  type IamSubject,
  type PermissionCatalog,
  type PermissionInfo,
  type PermissionPattern,
  type PermissionSpec,
  type ResolvedPermissions,
  type RoleDefinition,
  type RoleEntry,
  type RoleSpec,
} from "@academorix/iam-core";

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
  isOwnerOnlyPermission,
  isRoleBoundPermission,
  isRoleOnlyPermission,
  OWNER_ONLY_PERMISSIONS,
  isTeamScopedConsoleRole,
  resolvePermissions,
  ROLE_ONLY_HOLDERS,
  ROLE_ONLY_PERMISSIONS,
  roleCan,
  roleMayHave,
  STAFF_MODE_ROLE_KEYS,
  STAFF_ROLE_KEYS,
  subjectFromMe,
  TEAM_SCOPED_CONSOLE_ROLES,
  tenancyPermissionCheck,
  consoleCan,
  type AcademorixCondition,
  type AcademorixGrant,
  type AcademorixObject,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
  type ConsoleArea,
  type ConsoleRoleKey,
} from "./core/access/academy";

// --- The safeguarding lead: one rule for safety's rota and iam (ACA-3088) ---------------------
// A dsl grant leads the cases inside its scope subtree; conditions by iam's own evaluator.
export {
  holdsSafeguardingLead,
  holdsSafeguardingLeadSomewhere,
  isSafeguardingLeadGrant,
  SAFEGUARDING_LEAD_PERMISSION,
  SAFEGUARDING_LEAD_ROLE,
  safeguardingLeadIds,
  type HeldSafeguardingLeadGrant,
  type SafeguardingLeadGrant,
  type SafeguardingLeadSubject,
  type SafeguardingScopeNode,
} from "./core/access/safeguarding-lead";

// --- Oversight: authority-only keys and the authority roles' bundles (ACA-878) ----------------
export {
  AUTHORITY_PERMISSION_PREFIX,
  AUTHORITY_PERMISSIONS,
  AUTHORITY_ROLE_PERMISSIONS,
  authorityGrants,
  authorityKeysGained,
  authorityRolePermissions,
  isAuthorityOnlyPermission,
} from "./core/permissions/oversight";
