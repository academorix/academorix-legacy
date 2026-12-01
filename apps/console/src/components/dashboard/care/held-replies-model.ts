/**
 * The messages screen's notice "N replies arrived while messaging was off" (ACA-2889 follow-up),
 * as plain rules for held-replies-notice.tsx: when it shows, what it links, and its dismissal id.
 * Pure (no React, no imports) so node:test holds it (held-replies-model.test.ts). The count and
 * the conversations are the server's answer (`GET /messages/held-replies`); nothing is recounted.
 */

/** The server's answer, as far as the notice reads it. */
export interface HeldRepliesAnswer {
  count: number;
  threads: readonly { threadId: string; subject: string; count: number }[];
  replayedAt: string | null;
}

/** How many conversations the notice links before "and N more". */
export const HELD_NOTICE_LINKS = 5;

/** What the notice draws: its dismissal id, the count, the links and how many more there are. */
export interface HeldRepliesView {
  id: string;
  count: number;
  links: { threadId: string; subject: string; count: number }[];
  more: number;
}

/**
 * The dismissal id of one reopening: the newest replay. A person who dismissed it sees the notice
 * again only after the next reopening (a new replay time). At most 120 characters.
 */
export const heldNoticeId = (replayedAt: string): string => `messaging.held-replies:${replayedAt}`;

/**
 * The notice to draw, or null: nothing arrived while messaging was off, the answer has not come,
 * or this person dismissed this reopening's notice.
 */
export function heldRepliesView(
  answer: HeldRepliesAnswer | undefined,
  isDismissed: (id: string) => boolean,
): HeldRepliesView | null {
  if (!answer || answer.count <= 0 || answer.replayedAt === null) return null;
  const id = heldNoticeId(answer.replayedAt);
  if (isDismissed(id)) return null;
  const links = answer.threads.slice(0, HELD_NOTICE_LINKS).map((t) => ({ ...t }));
  return { id, count: answer.count, links, more: answer.threads.length - links.length };
}
