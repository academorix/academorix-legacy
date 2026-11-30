import { placeActions, spotsOf, type ActionDef } from "@/components/platform/actions/model.action";
import type { ActionRunner } from "@/components/platform/actions/runner.action";

import type { RowAction } from "./types";

/**
 * A list's actions declared once through the action system (R1-11), as `ResourceTable` reads
 * them: the row menu and the quick icons come from the `row` spot, the bulk bar from the `bulk`
 * spot for the rows selected right now. Cost still decides the confirmation, in the runner.
 */
export interface ListActions<T> {
  defs: readonly ActionDef<T>[];
  runner: ActionRunner;
}

/** The `row`-spot defs as the table's row actions: each one runs for its own row through the runner. */
export function rowActionsOf<T>({ defs, runner }: ListActions<T>): RowAction<T>[] {
  return defs
    .filter((d) => d.allowed !== false && spotsOf(d).includes("row"))
    .map((d) => ({
      id: d.id,
      label: d.label,
      icon: d.icon,
      tone: d.tone,
      cost: d.cost,
      shortcut: d.shortcut,
      // Placement decides per row (`appliesTo`); a row the action does not fit never shows it.
      isAvailable: (row: T) => placeActions(defs, "row", [row]).some((p) => p.id === d.id),
      onAction: (row: T) => {
        const placed = placeActions(defs, "row", [row]).find((p) => p.id === d.id);
        return placed ? runner.run(placed, [row], { spot: "row", anchor: "menu" }) : undefined;
      },
    }));
}
