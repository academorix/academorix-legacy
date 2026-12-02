/*
 * @academorix/tenancy — tenant context for a product's apps. It names no product: the app
 * passes its scope-type preset (`scopeTypes`) and namespaces its own scope storage.
 *
 *   "@academorix/tenancy"         platform-agnostic core: TenantProvider, hooks, the model
 *   "@academorix/tenancy/web"     TenantSwitcher + ScopeSwitcher for the console (React DOM)
 *   "@academorix/tenancy/native"  TenantList, ScopeChip, ScopeList for the app (React Native)
 *
 * The scope-type factory lives in @academorix/domain (the backend needs it too) and is
 * re-exported here; product presets are imported from the product's own package.
 */
export {
  TenantProvider,
  useActiveScope,
  useCan,
  useOptionalActiveScope,
  useAllOfLevel,
  useScopeLabel,
  useScopeLevels,
  useTenancyContext,
  useTenant,
  type PermissionCheck,
  type ScopeStorage,
  type TenancyValue,
  type TenantProviderProps,
} from "./core/context";
export { activeScope } from "./core/active-scope";
export { roleCheck } from "./core/checks";
export { TenantLabels } from "./core/tenant-labels";
export { localizeScopeOptions, scopeLevelWord, type ScopeLabelLanguage } from "./core/labels";
export {
  buildTenancyModel,
  inActiveScope,
  resolveActiveScope,
  scopeOptionsFor,
  type ScopeOption,
  type TenancyModel,
  type TenantBranding,
} from "./core/model";
export {
  defineScopeTypes,
  type ScopeTypeInput,
  type ScopeTypeSet,
  type TenantScopeConfig,
} from "@academorix/domain";
export * from "./core/host";
