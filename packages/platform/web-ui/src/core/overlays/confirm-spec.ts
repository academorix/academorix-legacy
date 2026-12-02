import type { ReactNode } from "react";

/**
 * What a confirmation says (ui.md "Confirming"): the words, the tone and the two ways it can wait.
 * The console's action system builds one per destructive action; the shared `ConfirmDialog` and
 * the leave guard read it.
 */
export interface ConfirmSpec {
  /** A node, so a consent dialog can draw a legal title through `useTn` (ACA-3020); the phone sheet names itself from it only when it is plain text. */
  title: ReactNode;
  body: ReactNode;
  confirmLabel: ReactNode;
  tone?: "danger" | "default";
  /** Not yet: Confirm is disabled and shows `waitingLabel` (with a spinner) instead of its label. */
  waiting?: boolean;
  waitingLabel?: string;
  /**
   * Not until the person has done what the body asks (every required box ticked, ACA-2251):
   * Confirm is disabled with its own label, no spinner. The body says what is missing.
   */
  confirmDisabled?: boolean;
}
