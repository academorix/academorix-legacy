import { Label, SearchField } from "@heroui/react";
import { useEffect, useState } from "react";

import { ALL, EnumCombobox } from "./pickers";

export { ALL };

/** A labelled single-choice filter; the first option ("All …") has the key `all`. */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
  className,
  hideLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { id: string; label: string; description?: string; group?: string }[];
  allLabel: string;
  className?: string;
  hideLabel?: boolean;
}) {
  return (
    <EnumCombobox
      allLabel={allLabel}
      className={className ?? "w-full sm:w-52"}
      hideLabel={hideLabel}
      label={label}
      options={options}
      value={value}
      onChange={(k) => onChange(k ?? ALL)}
    />
  );
}

export function SearchFilter({
  label,
  value,
  onChange,
  placeholder,
  compact,
  bare,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Small step (32 px on desktop): for a row whose neighbours are small buttons (L16). */
  compact?: boolean;
  /**
   * The v2 toolbar's search (list anatomy: one toolbar line): 228 px wide with no visible label
   * above it; `label` stays its accessible name.
   */
  bare?: boolean;
}) {
  return (
    <SearchField
      className={bare ? "w-full sm:w-[228px]" : "w-full sm:w-72"}
      name="search"
      value={value}
      onChange={onChange}
    >
      <Label className={bare ? "sr-only" : undefined}>{label}</Label>
      <SearchField.Group className={compact ? "md:h-8" : undefined}>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={placeholder} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

/** `value`, settled for `ms` — keeps a search box from issuing a request per keystroke. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
