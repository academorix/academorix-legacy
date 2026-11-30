/*
 * Chat features on top of threads (2.70, spec 054 OD-3): reactions, replies to a message,
 * edits, and per-member pin / archive. Safeguarding first: an edit never overwrites — the
 * original and every revision stay as evidence (oversight sees them all); only the sender
 * edits, and only inside the academy's edit window (`messaging.editWindowMinutes`).
 */

/** Default edit window when the academy hasn't set one (minutes; 0 turns editing off). */
export const DEFAULT_EDIT_WINDOW_MINUTES = 15;
export const MAX_EDIT_WINDOW_MINUTES = 1440;
/** Distinct reactions one member may leave on one message. */
export const MAX_REACTIONS_PER_MEMBER = 3;

/** A reaction is one emoji (with modifiers / ZWJ sequences), never text. */
export function validateReaction(emoji: string): string | null {
  const e = emoji.trim();
  if (!e || e.length > 16) return "Choose one emoji";
  if (!/^\p{Extended_Pictographic}/u.test(e)) return "Choose one emoji";
  if (/[\p{L}\p{N}\s]/u.test(e)) return "Choose one emoji";
  return null;
}

export interface ReactionRow {
  userId: string;
  emoji: string;
  at: Date | string;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
  names: string[];
}

/** Group reactions per emoji in first-reacted order. */
export function summarizeReactions(
  rows: readonly ReactionRow[],
  me: string,
  nameOf: (userId: string) => string,
): ReactionSummary[] {
  const sorted = [...rows].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const out = new Map<string, ReactionSummary>();
  for (const r of sorted) {
    const cur = out.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, names: [] };
    cur.count++;
    cur.mine ||= r.userId === me;
    cur.names.push(nameOf(r.userId));
    out.set(r.emoji, cur);
  }
  return [...out.values()];
}

/** Why `userId` can't edit the message now, or null. */
export function checkCanEdit(
  m: { senderUserId: string; sentAt: Date | string },
  userId: string,
  now: Date,
  windowMinutes: number,
): string | null {
  if (m.senderUserId !== userId) return "Only the sender can edit a message";
  if (windowMinutes <= 0) return "Your academy has turned off editing messages";
  if (now.getTime() - new Date(m.sentAt).getTime() > windowMinutes * 60_000)
    return `Messages can be edited for ${windowMinutes} minutes after sending`;
  return null;
}

/** The academy setting, clamped to what the platform supports. */
export function editWindow(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return DEFAULT_EDIT_WINDOW_MINUTES;
  return Math.min(n, MAX_EDIT_WINDOW_MINUTES);
}

export interface ReplyQuote {
  messageId: string;
  senderName: string;
  preview: string;
}

/** The quote shown above a reply; null when the original is gone (purged) or hidden for me. */
export function replyQuote(
  original: { id: string; senderName: string; body: string; attachments: number } | undefined,
): ReplyQuote | null {
  if (!original) return null;
  const body = original.body.trim();
  return {
    messageId: original.id,
    senderName: original.senderName,
    preview: body
      ? body.slice(0, 90)
      : `${original.attachments} attachment${original.attachments === 1 ? "" : "s"}`,
  };
}

/** Which folder filter a thread passes for the member; archived threads leave the inbox. */
export function inThreadFolder(
  t: { unread: number; pinned: boolean; archived: boolean },
  folder: string | undefined,
): boolean {
  if (folder === "archived") return t.archived;
  if (t.archived) return false;
  if (folder === "unread") return t.unread > 0;
  if (folder === "pinned") return t.pinned;
  return true;
}
