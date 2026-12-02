export {
  checkValue,
  defineSettings,
  DefinitionError,
  KEY_PATTERN,
  SCOPE_ORDER,
  validateDefinition,
  type Control,
  type DefinitionsFile,
  type MoneyValue,
  type Scope,
  type Sensitivity,
  type SettingDefinition,
  type SettingOption,
  type SettingSpec,
  type SettingType,
  type StricterKind,
  type Surface,
  type ValidateContext,
  type WritableScope,
} from "./core/define";
export { describeBound, lessStrict } from "./core/stricter";
export {
  parentLayers,
  resolve,
  resolveKey,
  type EffectiveEntry,
  type EffectiveSet,
  type Layer,
  type LayerValue,
  type ResolveOptions,
  type ScopeRef,
} from "./core/resolve";
export { buildRegistry, registryFingerprint, type Registry } from "./core/registry";
export { isSecret, maskForAudit, type SecretStatus } from "./core/sensitivity";
