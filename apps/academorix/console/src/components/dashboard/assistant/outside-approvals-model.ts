import { isApiError, stableErrorCode, type OutsideApproval } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * The Approvals page's decisions (ACA-2723), pure so they are tested without React
 * (outside-approvals-model.test.ts). Nothing here decides whether a press counts: the server
 * does, at every press. These only pick the words and the order the page shows.
 */

/** The write's present-tense name ("Book a session"); an unknown tool reads as "Make a change". */
export function outsideToolKey(tool: string): AcademorixMessageKey {
  if (tool === "book_session") return "assistant.outsideApprovals.tool.book_session";
  if (tool === "cancel_booking") return "assistant.outsideApprovals.tool.cancel_booking";
  return "assistant.outsideApprovals.tool.other";
}

/** What a failed read means for the page: not the person's (or gone), or not their own session. */
export type ReadRefusal = "not_found" | "own_session" | null;

export function readRefusalOf(e: unknown): ReadRefusal {
  if (isApiError(e, "not_found")) return "not_found";
  if (isApiError(e, "permission_denied")) return "own_session";
  return null;
}

/** What a refused press leads to: confirm it's you and press once more, or the server's words. */
export function pressRefusalOf(e: unknown): "step_up" | "refused" {
  return stableErrorCode(e) === "step_up_required" ? "step_up" : "refused";
}

/** A decided or expired card's line (null while it waits). */
export function decidedKey(state: OutsideApproval["state"]): AcademorixMessageKey | null {
  if (state === "approved") return "assistant.outsideApprovals.stateApproved";
  if (state === "declined") return "assistant.outsideApprovals.stateDeclined";
  if (state === "expired") return "assistant.outsideApprovals.stateExpired";
  return null;
}

/**
 * The cards in the order shown: the one the push opened first (in any state, so its outcome is
 * said in words), then every other waiting one, newest first as the server lists them.
 */
export function cardsInOrder(
  opened: OutsideApproval | null,
  waiting: readonly OutsideApproval[],
): readonly { approval: OutsideApproval; fromPush: boolean }[] {
  const rest = waiting
    .filter((a) => a.id !== opened?.id)
    .map((approval) => ({ approval, fromPush: false }));
  return opened ? [{ approval: opened, fromPush: true }, ...rest] : rest;
}
