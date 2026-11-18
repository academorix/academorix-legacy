import type { CommunityReactionSummary } from "./community";

/*
 * The member's own reaction on a post, comment or live session (spec 055). A member has at most
 * one reaction per item; choosing the same emoji again removes it. Console and mobile both read
 * `mine` off the server's summaries and send the result of `nextReaction` to `setReaction`
 * (`emoji: null` removes). The server stays the authority: this only decides what to send.
 * Counts and one emoji only, never a name.
 */

/** The emoji I reacted with, or null when I have not. */
export const myReaction = (
  reactions: readonly Pick<CommunityReactionSummary, "emoji" | "mine">[],
): string | null => reactions.find((r) => r.mine)?.emoji ?? null;

/** What to send when `emoji` is tapped: the same emoji again removes it (null), else it is set. */
export const nextReaction = (current: string | null, emoji: string): string | null =>
  current === emoji ? null : emoji;

/**
 * Whether a tap does anything. `onlyAdd` is for gestures that must never remove (a double tap on
 * a card): they do nothing when `emoji` is already mine. Without it every tap changes something.
 */
export const reactionTapChanges = (
  current: string | null,
  emoji: string,
  opts: { onlyAdd?: boolean } = {},
): boolean => !(opts.onlyAdd && current === emoji);
