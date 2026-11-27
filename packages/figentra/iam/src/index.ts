/*
 * @academorix/iam-core — the authorization factory. It names no product: a product defines its
 * catalog, roles and conditions with these and binds them in its own package.
 *
 *   "@academorix/iam-core"          definePermissions, defineRole, defineConditions, createIam
 *   "@academorix/iam-core/react"    createIamReact: IamProvider, useCan, <Can>, useExplain — web and native
 *   "@academorix/iam-core/refine"   the generic Refine accessControlProvider factory
 *
 * Pure TypeScript: the backend, the console and the app evaluate the same rules. Clients use
 * the answer to hide UI; the server's answer is the authority.
 */

export {
  defineConditions,
  intersects,
  type ConditionSet,
  type ConditionSpec,
  type IamObject,
  type IamSubject,
} from "./core/conditions";
export { covers, grantStatus, isWithin, type Grant, type GrantStatus } from "./core/grants";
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
