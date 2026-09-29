import { useMemo } from "react";

import { ComboField } from "./combo-field";
import { ALL, type PickerFieldProps, type PickerOption } from "./types";

/*
 * A fixed list (statuses, categories, periods, a role). Searchable like every picker; with
 * `allLabel` the first option is "All …" (id `all`) — the filter convention — and picking
 * nothing falls back to it. Single choice, or `multiple` for chips.
 *
 * Rule (TASKS.md "Console conventions"): ≤ 5 mutually exclusive *view* options → ViewSegment;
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
  if (props.multiple)
    return <ComboField {...(rest as EnumMultiComboboxProps)} multiple options={all} />;
  const single = rest as EnumComboboxProps;
  return (
    <ComboField
      {...single}
      multiple={false}
      options={all}
      value={single.value ?? (allLabel ? ALL : null)}
      onChange={(id) => single.onChange(id ?? (allLabel ? ALL : null))}
    />
  );
}
