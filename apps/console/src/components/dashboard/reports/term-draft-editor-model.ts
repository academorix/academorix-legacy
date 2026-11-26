export type TermDraftState = "draft" | "kept" | "discarded" | "shared";

export const TERM_DRAFT_MAX = 2000;

/** The chip lifecycle a draft state shows as (the chip carries an icon and the word). */
export function termDraftChip(state: string): "pending" | "published" | "inactive" {
  if (state === "kept" || state === "shared") return "published";
  if (state === "discarded") return "inactive";
  return "pending";
}

export interface TermDraftActions {
  edit: boolean;
  keep: boolean;
  discard: boolean;
  restore: boolean;
  share: boolean;
}

/**
 * What the coach can press on a draft in this state. The server decides (it refuses the rest);
 * this only hides what cannot work: nothing is editable once shared, a discarded draft can only
 * be restored, and only a kept draft with no unsaved edits can be shared.
 */
export function termDraftActions(state: string, dirty: boolean): TermDraftActions {
  const open = state === "draft" || state === "kept";
  return {
    edit: open,
    keep: state === "draft" && !dirty,
    discard: open,
    restore: state === "discarded",
    share: state === "kept" && !dirty,
  };
}

/** `null` when the text can be saved, else a word for why not. */
export function termDraftTextProblem(text: string): "empty" | "tooLong" | null {
  const t = text.trim();
  if (!t) return "empty";
  return t.length > TERM_DRAFT_MAX ? "tooLong" : null;
}
