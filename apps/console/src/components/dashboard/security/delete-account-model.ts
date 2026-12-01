/*
 * "Delete account" on Sign-in & security (ACA-2557, Legal v2.2 T10: the console's own way to delete
 * the account, beside the app's and the website's). The pure parts, tested without React:
 *
 *   the typed word   DELETE, or the word the field shows in this language (as the app accepts), with
 *                    stray spaces and case forgiven;
 *   the refusals     identity's two answers that are a path, not a failure: an academy owner must
 *                    transfer ownership first (`failed_precondition`, "transfer ownership first",
 *                    spec 054 B9), and an Ops operator must sign in again with a second factor
 *                    (`permission_denied`, ACA-2438). Anything else is a failure the dialog shows.
 */

/** identity's stable message for an academy owner (`OWNER_DELETION_REFUSED`). */
export const OWNER_DELETION_REFUSED = "transfer ownership first";

/** identity's message for an operator whose session proved no second factor (ACA-2438). */
const OPERATOR_FACTOR_PREFIX = "confirm it's you";

/** Whether the typed word confirms the deletion: DELETE or the localized word, any case. */
export function deletionWordMatches(typed: string, localized: string): boolean {
  const word = typed.trim().toUpperCase();
  if (word === "DELETE") return true;
  const own = localized.trim().toUpperCase();
  return own !== "" && word === own;
}

export type DeletionRefusal = "owner" | "operator" | null;

const field = (e: unknown, key: "code" | "message"): unknown =>
  typeof e === "object" && e !== null && key in e ? Reflect.get(e, key) : undefined;

/** Which path a refusal of `POST /identity/me/deletion` asks for, or null for a plain failure. */
export function deletionRefusal(e: unknown): DeletionRefusal {
  const code = field(e, "code");
  const message = field(e, "message");
  if (code === "failed_precondition" && message === OWNER_DELETION_REFUSED) return "owner";
  if (
    code === "permission_denied" &&
    typeof message === "string" &&
    message.startsWith(OPERATOR_FACTOR_PREFIX)
  )
    return "operator";
  return null;
}
