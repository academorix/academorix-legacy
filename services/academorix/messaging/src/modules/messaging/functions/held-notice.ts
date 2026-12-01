/**
 * The console notice "N replies arrived while messaging was off" (ACA-2889 follow-up, CTO 30 Nov
 * 2026), as plain rules: no Encore, no database, so plain Vitest holds them (held-notice.test.ts).
 *
 * When the academy turns messaging back on, the replies held while it was off are replayed into
 * their threads (inbound-replay.ts). Staff with messaging access then see, on the messages screen,
 * how many arrived while it was off and a link to each conversation they went into:
 *
 * 1. The count comes from the held-replies table (`inbound_dead_letters`): a held reply that was
 *    replayed is the message with the held row's id, so the row joined to its message gives the
 *    thread it was replayed into (a live reply's row has an id no message has, so it never counts).
 * 2. Only replies replayed in the last HELD_NOTICE_DAYS days count: the notice is about the latest
 *    reopening, not every reply ever held.
 * 3. Only threads the viewer is a member of count and are linked: a coach sees the replies in their
 *    own conversations, never another branch's (the endpoint passes the viewer's thread ids).
 * 4. Threads newest replay first (then the thread id), at most HELD_NOTICE_THREADS of them; the
 *    count is every counted reply, linked or not. `replayedAt` is the newest replay: the notice's
 *    identity, so a person who dismissed it sees it again only after the next reopening.
 *
 * Ids, counts and times only: no body, no sender, no name.
 */

/** How far back a replayed reply still counts for the notice. */
export const HELD_NOTICE_DAYS = 7;

/** How many threads the notice links at most. */
export const HELD_NOTICE_THREADS = 20;

/** One held reply that was replayed: the thread it went into and when. */
export interface ReplayedReply {
  threadId: string;
  replayedAt: Date;
}

/** One linked thread: how many of the counted replies went into it, and the newest replay. */
export interface HeldNoticeThread {
  threadId: string;
  count: number;
  replayedAt: Date;
}

/** The notice: the count, the linked threads, and the newest replay (null: nothing to show). */
export interface HeldNotice {
  count: number;
  threads: HeldNoticeThread[];
  replayedAt: Date | null;
}

/** The earliest replay time that still counts at `now` (rule 2). */
export const heldNoticeSince = (now: Date): Date =>
  new Date(now.getTime() - HELD_NOTICE_DAYS * 24 * 60 * 60 * 1000);

/** The notice for one viewer: rules 1 to 4 over the replayed rows the store returned. */
export function heldNotice(
  rows: readonly ReplayedReply[],
  readable: ReadonlySet<string>,
  now: Date,
): HeldNotice {
  const since = heldNoticeSince(now).getTime();
  const byThread = new Map<string, HeldNoticeThread>();
  let count = 0;
  let newest: Date | null = null;
  for (const r of rows) {
    if (!readable.has(r.threadId) || r.replayedAt.getTime() < since) continue;
    count++;
    if (!newest || r.replayedAt.getTime() > newest.getTime()) newest = r.replayedAt;
    const t = byThread.get(r.threadId);
    if (!t) byThread.set(r.threadId, { threadId: r.threadId, count: 1, replayedAt: r.replayedAt });
    else {
      t.count++;
      if (r.replayedAt.getTime() > t.replayedAt.getTime()) t.replayedAt = r.replayedAt;
    }
  }
  const threads = [...byThread.values()]
    .sort(
      (a, b) =>
        b.replayedAt.getTime() - a.replayedAt.getTime() || a.threadId.localeCompare(b.threadId),
    )
    .slice(0, HELD_NOTICE_THREADS);
  return { count, threads, replayedAt: newest };
}
