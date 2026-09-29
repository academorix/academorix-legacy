/*
 * Every dropdown in the console is one of these (TASKS.md "Console conventions" → pickers).
 * A raw HeroUI `Select`, `NativeSelect` or `<select>` outside this folder fails
 * `pnpm --filter @academorix/console check:pickers`.
 */
export { ComboField, type ComboFieldProps } from "./combo-field";
export { EnumCombobox, type EnumComboboxProps, type EnumMultiComboboxProps } from "./enum-combobox";
export {
  EntityCombobox,
  type EntityComboboxProps,
  type EntityMultiComboboxProps,
} from "./entity-combobox";
export {
  HeaderScopeCombobox,
  ScopeCombobox,
  scopeOptions,
  type ScopeComboboxProps,
  type ScopeMultiComboboxProps,
} from "./scope-combobox";
export { ALL, groupOptions, matchesQuery, SEARCH_THRESHOLD, type PickerOption } from "./types";
