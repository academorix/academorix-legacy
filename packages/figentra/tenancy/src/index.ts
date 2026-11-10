/*
 * @academorix/tenancy — tenant context for a product's apps. It names no product: the app
 * passes its scope-type preset (`scopeTypes`) and namespaces its own scope storage.
 *
 *   "@academorix/tenancy"         platform-agnostic core: TenantProvider, hooks, the model
 *   "@academorix/tenancy/web"     TenantSwitcher + ScopeSwitcher for the console (React DOM)
 *   "@academorix/tenancy/native"  TenantList, ScopeChip, ScopeList for the app (React Native)
 *
 * The scope-type factory (`defineScopeTypes`) and the level resolution live here; a product keeps
 * its preset in its own package and registers its snapshot type through `TenancyRegister`
 * (`export *` below, so a `declare module` augmentation reaches the interface).
 */
export {
  TenantProvider,
  useActiveScope,
  useCan,
  useScopeLabel,
  useScopeLevels,
  useTenancyContext,
  useTenant,
  type PermissionCheck,
  type ScopeStorage,
  type TenancyValue,
  type TenantProviderProps,
} from "./core/context";
export { roleCheck } from "./core/checks";
export {
  buildTenancyModel,
  inActiveScope,
  resolveActiveScope,
  scopeOptionsFor,
  type ScopeOption,
  type TenancyModel,
  type TenantBranding,
} from "./core/model";
export * from "./core/register";
export {
  defineScopeTypes,
  isWithin,
  levelLabel,
  MAX_SCOPE_DEPTH,
  resolveScopeLevels,
  ScopeTypeError,
  visibleScopeLevels,
  type ScopeLabelOverride,
  type ScopeLevel,
  type ScopeLevels,
  type ScopeNodeShape,
  type ScopeRole,
  type ScopeType,
  type ScopeTypeInput,
  type ScopeTypeSet,
  type TenantScopeConfig,
} from "./core/scopes";
