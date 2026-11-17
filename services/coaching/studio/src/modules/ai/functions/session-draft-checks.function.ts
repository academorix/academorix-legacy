// Academorix file contract:
// Purpose: Checks the model's session draft text and board operations for special terms, ratings and language, dropping what fails.
// Boundary: what session-draft-checks.function declares and nothing the rest of the ai module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { SessionDraft, SessionDraftBlock } from "@academorix/domain";

import { checkDraft, ratingPhrases } from "../../../../../../insights/assistant/checks";
import { specialTerms } from "../../../../../../lib/special-terms";

/*
 * The session draft's output checks (POST /studio/ai/session-draft), the pure part: the model's
 * free text is checked like any assistant answer before the coach sees it (docs/AI.md §2.6) —
 * the shared `checkDraft` (special-category leakage, no-ratings, language) plus no health /
 * safeguarding word at all, on the objectives and each block's title and notes; and the free text
 * inside the board ops (a token label, a step note) that the coach could keep on the board. A
 * failing block is dropped, a failing objectives line is emptied, and a block whose ops carry a
 * failing label or note loses its board proposal (ops build on each other by ref, so they go
 * together). Never softened. No Encore.
 */

/** Free text the model wrote, checked against what it was sent (`sent`) in the coach's locale. */
export function draftTextOk(text: string, sent: string, locale: string): boolean {
  if (!text) return false;
  if (specialTerms(text).length) return false;
  return checkDraft(text, sent, locale, 1).pass;
}

/** The label / note strings inside a block's board ops, each free of special terms and ratings. */
export function draftOpsOk(
  ops: readonly { label?: string | null; note?: string | null }[],
  sent: string,
): boolean {
  return ops.every((o) =>
    [o.label, o.note].every(
      (t) => !t || (specialTerms(t).length === 0 && ratingPhrases(t, sent).length === 0),
    ),
  );
}

export interface CheckedBlock extends SessionDraftBlock {
  /** False when an op's label or note failed: the block is shown without a board proposal. */
  opsOk: boolean;
}

/** The draft with every check applied. */
export function checkedSessionDraft(
  d: SessionDraft,
  sent: string,
  locale: string,
): { objectives: string; blocks: CheckedBlock[] } {
  const blocks = d.blocks
    .filter((b) => !!b.title && draftTextOk(`${b.title}\n${b.notes ?? ""}`.trim(), sent, locale))
    .map((b) => ({
      ...b,
      opsOk: draftOpsOk(b.ops as { label?: string | null; note?: string | null }[], sent),
    }));
  return {
    objectives: draftTextOk(d.objectives, sent, locale) ? d.objectives : "",
    blocks,
  };
}
