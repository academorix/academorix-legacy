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

/**
 * A visible row action with the reason it cannot run now ("not now": shown disabled, the reason
 * in a tooltip), or null. An action that declares none can always run.
 */
export function rowActionStates<T>(
  actions: readonly RowAction<T>[],
  row: T,
): { action: RowAction<T>; notNow: string | null }[] {
  return visibleRowActions(actions, row).map((action) => ({
    action,
    notNow: action.notNow ?? null,
  }));
}
