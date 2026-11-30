import type { OnFileFact, VisitPackItem } from "@academorix/oversight-api";

import type { Draft, Problem } from "@/functions/checklist-draft.function";

/*
 * What every answer control takes (`answer-control.tsx` picks the control by the item's family). A control
 * edits the draft and says nothing else: saving, the outbox and the history are the item card's. A control that
 * is a single tap (a choice) calls `commit` with its choice, so choosing is saving; the others only `onChange`
 * and the card shows their Save button.
 */
export interface AnswerControlProps {
  item: VisitPackItem;
  draft: Draft;
  /** Changes part of the draft. */
  onChange: (patch: Partial<Draft>) => void;
  /** Applies the patch and saves the answer at once (a tap on a choice). */
  commit: (patch: Partial<Draft>) => void;
  /** What is wrong with the draft, at the part of the control it names. */
  problem: Problem | null;
  /** The answer is being written, or the outbox is not ready. */
  disabled: boolean;
  /** The phone: one column, short words. */
  compact: boolean;
  inspectionId: string;
  /** What the records on file say about this item (an `on_file` item). */
  fact: OnFileFact | undefined;
}
