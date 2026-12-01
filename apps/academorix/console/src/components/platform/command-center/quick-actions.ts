/*
 * K1 (ACA-703): which "start a form with this" rows typed text offers in the command center. Pure:
 * the dialog checks each form's address against what the person may open (the server still has
 * the last word) and the `palette.actions` flag, and draws the rows under the Assistant row.
 */

/** A form the command center can open with typed words filled in. */
export type QuickActionKind = "athlete" | "team" | "announce";

/** The forms, in the order their rows are listed, and the address each one opens. */
export const QUICK_ACTION_HREF: Readonly<Record<QuickActionKind, string>> = {
  athlete: "/people/athletes/new",
  team: "/teams/new",
  announce: "/communication/announcements/new",
};

/** Shortest typed text that offers a form (one letter is still a search). */
export const QUICK_ACTION_MIN = 2;
/** Longest typed text a row offers; longer text is a question for the Assistant, not a name. */
export const QUICK_ACTION_MAX = 120;
/** Longest text a name row offers (a name, not a sentence). */
const NAME_MAX_WORDS = 4;

export interface QuickActionInput {
  /** What was typed. */
  input: string;
  /** The @kind chip typed (`@athlete …`): a search, so no form is offered. */
  kind: string | null;
  /** A display id typed (ATH-000123): it opens that record instead. */
  displayId: boolean;
}

export interface QuickAction {
  kind: QuickActionKind;
  /** The typed words the form starts from. */
  text: string;
}

/**
 * The rows for typed text: none for a kind search, a display id, too little or too much text.
 * A name row (athlete, team) only for a short phrase without digits; the announcement row for any
 * text in range (its title).
 */
export function quickActionsFor({ input, kind, displayId }: QuickActionInput): QuickAction[] {
  const text = input.trim().split(/\s+/).join(" ");
  if (kind || displayId || text.startsWith("@")) return [];
  if (text.length < QUICK_ACTION_MIN || text.length > QUICK_ACTION_MAX) return [];
  const out: QuickAction[] = [];
  const nameLike = text.split(" ").length <= NAME_MAX_WORDS && !/\d/.test(text);
  if (nameLike) out.push({ kind: "athlete", text }, { kind: "team", text });
  out.push({ kind: "announce", text });
  return out;
}
