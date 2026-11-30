/*
 * Every dropdown in the console is one of these (apps/academorix/docs/src/internal/standards/console-conventions.md "Console conventions" → pickers):
 * a select-style trigger (`SelectField` — a plain Select for short lists, an Autocomplete with
 * a search field in the popover for long or async ones).
 * A raw HeroUI `Select`, `NativeSelect` or `<select>` outside this folder fails
 * `pnpm --filter @academorix/console check:pickers`.
 */
export { SelectField, type SelectFieldProps } from "./select-field";
export { EnumCombobox, type EnumComboboxProps, type EnumMultiComboboxProps } from "./enum-combobox";
export {
  EntityCombobox,
  type EntityComboboxProps,
  type EntityMultiComboboxProps,
} from "./entity-combobox";
export {
  TeamCombobox,
  TeamFilterSelect,
  teamDescription,
  type TeamComboboxProps,
  type TeamPickerTeam,
} from "./team-combobox";
export {
  HeaderScopeCombobox,
  ScopeCombobox,
  scopeOptions,
  type ScopeComboboxProps,
  type ScopeMultiComboboxProps,
} from "./scope-combobox";
export { ALL, groupOptions, matchesQuery, type PickerOption } from "./types";
export { scopeSwitcherRows } from "./scope-rows";
