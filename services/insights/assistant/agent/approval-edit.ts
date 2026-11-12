/*
 * The approval card's Edit (plan ai-full-scope §4): where the person finishes the change by hand.
 * Edit first cancels the card's ConfirmedWrite (a deny, so the token can never be used), then the
 * app opens the owning create flow with what the agent prepared, for the person to check and
 * submit there themselves. Built here from the write's resolved records (never from the model's
 * words); null when the write has no flow to finish it in, and the card then offers no Edit. Pure.
 */

export interface ApprovalEditRoute {
  /** expo-router path in the mobile app. */
  mobile: string;
  /** Console path, or null when the console has no such flow (the card shows no Edit there). */
  console: string | null;
}

const ID = /^[a-z]+_[A-Za-z0-9]+$/;
const idOf = (v: unknown): string | null => (typeof v === "string" && ID.test(v) ? v : null);

export function approvalEditRoute(
  tool: string,
  subject: Record<string, unknown>,
): ApprovalEditRoute | null {
  if (tool === "book_session") {
    const session = idOf(subject.sessionId);
    const athlete = idOf(subject.athleteId);
    if (!session) return null;
    return {
      mobile: `/events/${session}${athlete ? `?athleteId=${athlete}` : ""}`,
      console: `/schedule/events/${session}`,
    };
  }
  if (tool === "cancel_booking") return { mobile: "/family/schedule", console: null };
  return null;
}
