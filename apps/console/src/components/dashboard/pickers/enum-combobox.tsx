import { useMemo } from "react";

import { SelectField } from "./select-field";
import { ALL, SEARCH_THRESHOLD, type PickerFieldProps, type PickerOption } from "./types";

/*
 * A fixed list (statuses, categories, periods, a role). A select-style trigger: ≤ 7 options
 * open a plain list (type-ahead jumps), longer lists get a search field in the popover; with
 * `allLabel` the first option is "All …" (id `all`) — the filter convention — and picking
 * nothing falls back to it. Single choice, or `multiple` for chips.
 *
 * Rule (docs/standards/console-conventions.md "Console conventions"): ≤ 5 mutually exclusive *view* options → ViewSegment;
 * an entity or > 7 options → EntityCombobox / a searchable combobox; everything else → this.
 */

interface Base extends PickerFieldProps {
  options: readonly PickerOption[] | readonly { id: string; label: string }[];
  /** Adds a leading "All …" option with id `all`. */
  allLabel?: string;
  clearable?: boolean;
  variant?: "primary" | "secondary";
  "data-testid"?: string;
}

export interface EnumComboboxProps extends Base {
  multiple?: false;
  value: string | null;
  onChange: (id: string | null) => void;
}

export interface EnumMultiComboboxProps extends Base {
  multiple: true;
  value: readonly string[];
  onChange: (ids: string[]) => void;
}

export function EnumCombobox(props: EnumComboboxProps | EnumMultiComboboxProps) {
  const { options, allLabel, ...rest } = props;
  const all = useMemo<PickerOption[]>(
    () => [...(allLabel ? [{ id: ALL, label: allLabel }] : []), ...(options as PickerOption[])],
    [options, allLabel],
  );
  // The threshold counts the real options — the added "All …" row doesn't tip a 7-option
  // list into the searchable variant.
  const searchable = options.length > SEARCH_THRESHOLD;
  if (props.multiple)
    return (
      <SelectField
        {...(rest as EnumMultiComboboxProps)}
        multiple
        options={all}
        searchable={searchable}
      />
    );
  const single = rest as EnumComboboxProps;
  return (
    <SelectField
      {...single}
      multiple={false}
      options={all}
      searchable={searchable}
      value={single.value ?? (allLabel ? ALL : null)}
      onChange={(id) => single.onChange(id ?? (allLabel ? ALL : null))}
    />
  );
}
