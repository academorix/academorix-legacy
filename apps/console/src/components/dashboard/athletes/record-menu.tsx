import type { ReactNode } from "react";

import {
  ActionMenu,
  placeActions,
  type ActionDef,
  type ActionRunner,
} from "@/components/platform/actions";
import type { ContextMenuSpec } from "@/components/platform/context-menu";

/**
 * A record's `•••` menu and its right-click twin, both from the one action list (spot `record`).
 * The runner asks by cost; a not-now action stays in the menu with its reason and is left out of
 * the right-click list, as the row menus do. Empty when the person is offered nothing.
 */
export function recordMenu<T>({
  defs,
  record,
  runner,
  label,
}: {
  defs: readonly ActionDef<T>[];
  record: T;
  runner: ActionRunner;
  /** "Actions for Sara Ali": the menu's and its trigger's accessible name. */
  label: string;
}): { node: ReactNode; context: ContextMenuSpec | null; count: number } {
  const placed = placeActions(defs, "record", [record]);
  if (placed.length === 0) return { node: null, context: null, count: 0 };
  return {
    count: placed.length,
    node: (
      <ActionMenu label={label} placed={placed} records={[record]} runner={runner} spot="record" />
    ),
    context: {
      label,
      actions: placed.map((p) => ({
        id: p.id,
        label: p.label,
        icon: p.icon,
        tone: p.tone,
        disabledReason: p.notNow ?? undefined,
        shortcut: p.def.shortcut,
      })),
      onAction: (id) => {
        const p = placed.find((x) => x.id === id);
        if (p) void runner.run(p, [record], { spot: "record", anchor: "menu" });
      },
    },
  };
}
