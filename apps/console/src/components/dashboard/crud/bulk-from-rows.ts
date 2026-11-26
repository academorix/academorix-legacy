import type { BulkAction, ConfirmSpec, RowAction } from "./types";

/** What lifting needs from the list: the bulk runner, the bulk confirm words and the "applies to none" reason. */
export interface LiftDeps<T> {
  run: (
    rows: readonly T[],
    write: (row: T) => Promise<unknown>,
    applies?: (row: T) => boolean,
  ) => Promise<unknown>;
  confirm: (action: string, count: number, tone: "danger" | "default") => ConfirmSpec;
  /** The reason shown when the action applies to none of the selected rows. */
  noneApply: string;
}

/**
 * The row actions a list marked `bulk` as bulk-bar actions (12.35b), so a list that has only row
 * actions gets the same bar as one with declared bulk actions. Each runs the row write over the
 * selection one row at a time (every call through its own mutation hook), skips the rows the row
 * action's `isAvailable` leaves out (the server's answer, never a permission recomputed here), and
 * asks first with the count when the row action is destructive or asks for one row. An action that
 * applies to none of the selected rows shows disabled with the reason. An id the list already
 * declares as a bulk action wins.
 */
export function liftRowActions<T>(
  rowActions: readonly RowAction<T>[],
  selected: readonly T[],
  declared: readonly BulkAction<T>[],
  deps: LiftDeps<T>,
): BulkAction<T>[] {
  const taken = new Set(declared.map((a) => a.id));
  const lifted: BulkAction<T>[] = [];
  for (const a of rowActions) {
    if (!a.bulk || taken.has(a.id)) continue;
    const label = (typeof a.bulk === "object" && a.bulk.label) || a.label;
    const applies = a.isAvailable;
    const asks = a.tone === "danger" || a.confirm !== undefined;
    const none = selected.length > 0 && applies !== undefined && !selected.some(applies);
    lifted.push({
      id: a.id,
      label,
      icon: a.icon,
      tone: a.tone,
      shortcut: a.shortcut,
      state: a.state,
      notNow: a.notNow ?? (none ? deps.noneApply : null),
      onAction: (rows) =>
        deps.run(
          rows,
          async (row) => {
            await a.onAction(row);
          },
          applies,
        ),
      confirm: asks
        ? (rows) => {
            const count = applies ? rows.filter(applies).length : rows.length;
            return deps.confirm(label, count, a.tone === "danger" ? "danger" : "default");
          }
        : undefined,
    });
  }
  return [...declared, ...lifted];
}
