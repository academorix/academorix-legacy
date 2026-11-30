/*
 * Pure helpers behind SearchableSelect and SearchableMultiSelect (kept apart so they are tested
 * without React Native).
 */

/** What the open list shows. A list still loading or failed never reads "No matches". */
export type ListState = "loading" | "error" | "list";

export function listState({
  isLoading,
  isError,
}: {
  isLoading?: boolean;
  isError?: boolean;
}): ListState {
  // A failed load wins only when nothing is on the way: a retry in flight shows the spinner.
  if (isLoading) return "loading";
  if (isError) return "error";
  return "list";
}

/**
 * A picker's `isLoading` / `isError` from the query behind its options. Data on screen wins (a
 * background refetch that fails keeps the list); a query paused offline with nothing yet counts as
 * failed, so the person sees "couldn't load" instead of a list that reads as empty.
 */
export function optionsQueryState(q: {
  data: unknown;
  isLoading: boolean;
  isError: boolean;
  fetchStatus: string;
}): { isLoading: boolean; isError: boolean } {
  if (q.data !== undefined) return { isLoading: false, isError: false };
  return { isLoading: q.isLoading, isError: q.isError || q.fetchStatus === "paused" };
}

/**
 * The chosen values as `{ value, label }` pairs in the caller's order (the order they were
 * picked). A value missing from the current options (a search that moved on, a list still
 * loading) is kept, labelled with `fallbackLabel` (its own value by default), so the next change
 * never drops it.
 */
export function chosenPairs(
  options: readonly { value: string; label: string }[],
  values: readonly string[],
  fallbackLabel: (value: string) => string = (v) => v,
): { value: string; label: string }[] {
  const seen = new Set<string>();
  return values.flatMap((v) => {
    if (seen.has(v)) return [];
    seen.add(v);
    const o = options.find((x) => x.value === v);
    return [{ value: v, label: o ? o.label : fallbackLabel(v) }];
  });
}
