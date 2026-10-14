import type { RowAction } from "./types";

/**
 * Filters row actions to those visible for a given row.
 * An action without `isAvailable` is always visible.
 * Actions are returned in their original order.
 */
export function visibleRowActions<T>(actions: readonly RowAction<T>[], row: T): RowAction<T>[] {
  return actions.filter((action) => {
    if (!action.isAvailable) return true;
    return action.isAvailable(row);
  });
}
