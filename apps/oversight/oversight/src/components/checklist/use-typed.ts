import type { OnFileFact, VisitChecklist, VisitPack } from "@academorix/oversight-api";
import { useMemo } from "react";

import {
  buildItemStates,
  progressOf,
  sectionsOf,
  type ItemState,
  type SectionView,
} from "@/functions/checklist-items.function";
import { useOutbox, useVisitLedger } from "@/components/inspector-outbox/inspector-outbox";

const NO_PENDING: ReadonlySet<string> = new Set();

/** A visit's typed checklist: the pack's items joined to what the server holds and what this device answered. */
export interface TypedView {
  pack: VisitPack;
  states: readonly ItemState[];
  byKey: ReadonlyMap<string, ItemState>;
  sections: readonly SectionView[];
  progress: { items: number; answered: number };
  facts: ReadonlyMap<string, OnFileFact>;
}

/**
 * Joins the visit's pack to its answers (`lib/checklist-items.ts`). `null` while there is no pack: a screen then
 * draws the older four-answer rows, so a visit is never hidden because the pack could not be read.
 */
export function useTypedChecklist(
  checklist: VisitChecklist,
  pack: VisitPack | undefined,
  pendingItems: ReadonlySet<string> = NO_PENDING,
): TypedView | null {
  const ledger = useVisitLedger(checklist.inspection.id);
  const outbox = useOutbox();
  return useMemo(() => {
    if (!pack || pack.items.length === 0) return null;
    const states = buildItemStates(pack.items, checklist, ledger, outbox.items, pendingItems);
    return {
      pack,
      states,
      byKey: new Map(states.map((s) => [s.item.key, s])),
      sections: sectionsOf(states),
      progress: progressOf(states),
      facts: new Map(pack.onFile.map((f) => [f.itemKey, f])),
    };
  }, [pack, checklist, ledger, outbox.items, pendingItems]);
}
