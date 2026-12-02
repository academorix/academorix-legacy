import type { Handover, HandoverChecks } from "@academorix/api";

/*
 * The shift handover's screen rules (ACA-1507; board console-recognition IdeaShiftHandoverPhone
 * frames 1 and 2). Pure: no React, no native imports, so they are tested without rendering. The
 * server decides everything that matters (who may hand over, who reads, the note's limits, a
 * child's health refused); these only say what to draw.
 */

export type CheckKey = keyof HandoverChecks;

/** The board's order of the four checks. */
export const CHECK_ORDER: readonly CheckKey[] = [
  "keysReturned",
  "pickupsDone",
  "issueReported",
  "equipmentBack",
];

/** The form's starting checks: nothing ticked until the person says so. */
export const NO_CHECKS: HandoverChecks = {
  keysReturned: false,
  pickupsDone: false,
  issueReported: false,
  equipmentBack: false,
};

/**
 * How the reader sees a check: "done" (keys back, pickups done, equipment back), "attention"
 * (an issue was reported, or something was not done). Words and an icon carry it, never colour
 * alone.
 */
export type CheckState = "done" | "attention";

export interface CheckLine {
  key: CheckKey;
  state: CheckState;
  /** The yes or no as handed over (an issue reported is a yes that needs attention). */
  value: boolean;
}

export function checkLines(checks: HandoverChecks): CheckLine[] {
  return CHECK_ORDER.map((key) => {
    const value = checks[key];
    const state: CheckState =
      key === "issueReported" ? (value ? "attention" : "done") : value ? "done" : "attention";
    return { key, state, value };
  });
}

/** The note's lines as the reader sees them, one item each. */
export function noteLines(note: string | null): string[] {
  if (!note) return [];
  return note
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** Whether the note fits (the server's own limit, from the draft). */
export const noteTooLong = (note: string, max: number): boolean => note.trim().length > max;

/** Whether the send button may be pressed. */
export function canSendHandover(i: {
  hasShift: boolean;
  online: boolean;
  pending: boolean;
  note: string;
  noteMax: number;
}): boolean {
  return i.hasShift && i.online && !i.pending && !noteTooLong(i.note, i.noteMax);
}

/** The handovers waiting for the reader on Today: addressed to them and not read, newest first. */
export function waitingHandovers(items: readonly Handover[]): Handover[] {
  return items.filter((h) => h.canMarkRead).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
}
