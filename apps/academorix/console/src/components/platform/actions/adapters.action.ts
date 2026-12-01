import type { BulkAction, BulkActionCall, RowAction } from "@/components/dashboard/crud/types";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { ContextMenuAction, ContextMenuSpec } from "../context-menu";

import { audienceOf, type PlacedAction } from "./model.action";
import type { ActionRunner } from "./runner.action";

/*
 * Adapters from placed actions to the shapes the shared surfaces already take: the bulk bar's
 * `BulkAction`, the table's `RowAction`, the context menu's spec. A surface reads the registry
 * through these and keeps its own look.
 */

type T = Translate<AcademorixMessageKey>;

/** In-place words for an action that reaches people, or undefined. */
function inPlaceOf<R>(p: PlacedAction<R>, records: readonly R[], t: T) {
  if (p.confirmation !== "in-place") return undefined;
  const count = audienceOf(p.def, records);
  return {
    armedLabel: t("console.actions.people.armed", { action: p.label, count }),
    announce: t("console.actions.people.announce", { action: p.label, count }),
  };
}

/** Bulk-spot placed actions as bulk-bar actions that run through `runner`. */
export function toBulkActions<R>(
  placed: readonly PlacedAction<R>[],
  runner: ActionRunner,
  t: T,
  records: readonly R[],
): BulkAction<R>[] {
  return placed.map((p) => ({
    id: p.id,
    label: p.label,
    icon: p.icon,
    tone: p.tone,
    cost: p.def.cost,
    notNow: p.notNow,
    state: runner.stateOf(p.id),
    shortcut: p.def.shortcut,
    inPlace: inPlaceOf(p, records, t),
    onAction: (rows: readonly R[], call?: BulkActionCall) =>
      runner.run(p, rows, {
        spot: "bulk",
        anchor: call?.anchor,
        confirmed: call?.confirmed,
        after: call?.done,
      }),
  }));
}

/** Row-spot placed actions as the table's per-row actions (a row is a selection of one). */
export function toRowActions<R>(
  placed: readonly PlacedAction<R>[],
  row: R,
  runner: ActionRunner,
): RowAction<R>[] {
  return placed.map((p) => ({
    id: p.id,
    label: p.label,
    icon: p.icon,
    tone: p.tone,
    cost: p.def.cost,
    notNow: p.notNow,
    shortcut: p.def.shortcut,
    onAction: () => runner.run(p, [row], { spot: "row", anchor: "menu" }),
  }));
}

/** Row-spot placed actions as the right-click menu: the same list the `•••` menu shows. */
export function toContextMenu<R>(
  placed: readonly PlacedAction<R>[],
  row: R,
  runner: ActionRunner,
  label: string,
): ContextMenuSpec {
  const actions: ContextMenuAction[] = placed.map((p) => ({
    id: p.id,
    label: p.label,
    icon: p.icon,
    tone: p.tone,
    disabledReason: p.notNow ?? undefined,
    shortcut: p.def.shortcut,
  }));
  return {
    label,
    actions,
    onAction: (id) => {
      const p = placed.find((x) => x.id === id);
      if (p) void runner.run(p, [row], { spot: "row", anchor: "menu" });
    },
  };
}
