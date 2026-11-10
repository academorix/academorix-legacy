/*
 * @academorix/iam — the single source of truth for authorization.
 *
 *   "@academorix/iam"          the factory (definePermissions, defineRole, defineConditions,
 *                              createIam); a product binds its own catalog to it
 *   "@academorix/iam/react"    createIamReact(iam): IamProvider, useCan, <Can>, useExplain
 *                              for a product's catalog — web and native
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

// --- Refine adapter (no Refine import; also under "@academorix/iam/refine") --------------------
export {
  createIamAccessControl,
  DEFAULT_READ_ACTIONS,
  type AccessContext,
  type AccessControlOptions,
  type AccessMessages,
  type CanParamsLike,
  type CanResultLike,
  type IamAccessControl,
  type ResourcePolicy,
} from "./refine/access-control";
