import { useEffect, useRef, useState, type ReactNode } from "react";

import { SelectField } from "./select-field";
import type { PickerFieldProps, PickerOption } from "./types";

/*
 * A record picker: athletes, guardians, teams, staff, vendors. Either a loaded list
 * (`options`, filtered locally) or an async search (`load(query)`, debounced 200ms, stale
 * responses dropped). Grouped sections via `option.group`, a description line, loading and
 * empty states, clearable, single or `multiple` (chips).
 */

interface Base extends PickerFieldProps {
  /** A loaded list (filtered as the user types)… */
  options?: readonly PickerOption[];
  /** …or an async search. Called with "" when the field opens. */
  load?: (query: string) => Promise<readonly PickerOption[]>;
  /** Labels for values not yet loaded (an edit form's current value). */
  selectedOptions?: readonly PickerOption[];
  emptyLabel?: string;
  clearable?: boolean;
  isLoading?: boolean;
  renderStart?: (o: PickerOption) => ReactNode;
  variant?: "primary" | "secondary";
  "data-testid"?: string;
}

export interface EntityComboboxProps extends Base {
  multiple?: false;
  value: string | null;
  onChange: (id: string | null) => void;
}

export interface EntityMultiComboboxProps extends Base {
  multiple: true;
  value: readonly string[];
  onChange: (ids: string[]) => void;
}

export function EntityCombobox(props: EntityComboboxProps | EntityMultiComboboxProps) {
  const {
    options,
    load,
    selectedOptions,
    isLoading: loadingProp,
    clearable = true,
    ...rest
  } = props;
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<readonly PickerOption[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  // Callers pass inline functions; search on query changes, not on identity changes.
  const loadRef = useRef(load);
  loadRef.current = load;
  const hasLoad = Boolean(load);

  useEffect(() => {
    const load = loadRef.current;
    if (!load) return;
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      load(query)
        .then((r) => n === seq.current && setFound(r))
        .catch(() => n === seq.current && setFound([]))
        .finally(() => n === seq.current && setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [hasLoad, query]);

  const list = [...(selectedOptions ?? []), ...(load ? found : (options ?? []))];
  const dedup = [...new Map(list.map((o) => [o.id, o])).values()];
  const common = {
    ...rest,
    clearable,
    // Records are always searchable (docs/standards/console-conventions.md picker rule), however short the first page.
    searchable: true,
    filterLocally: !load,
    isLoading: loadingProp || loading,
    options: dedup,
    onQueryChange: load ? setQuery : undefined,
  };
  return props.multiple ? (
    <SelectField {...(common as EntityMultiComboboxProps & typeof common)} multiple />
  ) : (
    <SelectField {...(common as EntityComboboxProps & typeof common)} multiple={false} />
  );
}
