/*
 * @academorix/tenancy — tenant context for every Academorix app.
 *
 *   "@academorix/tenancy"         platform-agnostic core: TenantProvider, hooks, the model
 *   "@academorix/tenancy/web"     TenantSwitcher + ScopeSwitcher for the console (React DOM)
 *   "@academorix/tenancy/native"  TenantList, ScopeChip, ScopeList for the app (React Native)
 *
 * The scope-type factory and the Academorix preset live in @academorix/domain (the API
 * fixtures need them too) and are re-exported here.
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
export {
  ACADEMORIX_SCOPE_PRESETS,
  ACADEMORIX_SCOPE_TYPES,
  defineScopeTypes,
  type ScopeTypeInput,
  type ScopeTypeSet,
  type TenantScopeConfig,
} from "@academorix/domain";
