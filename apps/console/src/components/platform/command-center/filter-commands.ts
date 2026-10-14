/*
 * Filter commands for the command center (spec 056 X.5, 5/2.4).
 * Every open ResourceTable registers a "Filter this page" group: one command per
 * filter option (except "all"), plus Clear filters when filters are active.
 */

/**
 * Build command specs for table filters.
 *
 * @param filters - The table's filter definitions (id, label, options).
 * @param active - Current filter values keyed by filter id.
 * @param allValue - The value that represents "all" (skipped in commands).
 * @param maxOptions - Skip filters with more than this many options (default 12).
 * @returns Array of command specs: {id, filterId, optionId, filterLabel, optionLabel, isCurrent}.
 */
export function filterCommandSpecs(
  filters: readonly {
    id: string;
    label: string;
    options: readonly { id: string; label: string }[];
  }[],
  active: Record<string, string>,
  allValue: string,
  maxOptions = 12,
): {
  id: string;
  filterId: string;
  optionId: string;
  filterLabel: string;
  optionLabel: string;
  isCurrent: boolean;
}[] {
  const specs: {
    id: string;
    filterId: string;
    optionId: string;
    filterLabel: string;
    optionLabel: string;
    isCurrent: boolean;
  }[] = [];

  for (const f of filters) {
    // Skip filters with too many options
    if (f.options.length > maxOptions) continue;

    for (const opt of f.options) {
      // Skip the "all" value
      if (opt.id === allValue) continue;

      const isCurrent = active[f.id] === opt.id;
      specs.push({
        id: `filter.${f.id}.${opt.id}`,
        filterId: f.id,
        optionId: opt.id,
        filterLabel: f.label,
        optionLabel: opt.label,
        isCurrent,
      });
    }
  }

  return specs;
}
