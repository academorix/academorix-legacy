import type { MatchLogEvent } from "./events";

/*
 * The coach's device keeps working with no signal: every tap goes into this queue first and is
 * synced in batches (the server is idempotent on `clientEventId`). Pure: the app holds the queue
 * in state and persists `persistableMatchQueue(queue)`, which keeps ids, minutes and kinds only — never a
 * name, and never a note's text (a note waits in memory until it syncs).
 */

export type QueuedMatchEvent = Omit<MatchLogEvent, "id" | "voidedAt"> & { fixtureId: string };

export type MatchQueueItem =
  | { op: "event"; clientEventId: string; fixtureId: string; event: QueuedMatchEvent }
  | { op: "void"; clientEventId: string; fixtureId: string; eventId: string };

export interface MatchQueue {
  items: readonly MatchQueueItem[];
}

export const emptyMatchQueue = (): MatchQueue => ({ items: [] });

/** Add a tap. The same `clientEventId` twice is kept once. */
export function enqueueMatchEvent(q: MatchQueue, item: MatchQueueItem): MatchQueue {
  if (q.items.some((x) => x.op === item.op && x.clientEventId === item.clientEventId)) return q;
  return { items: [...q.items, item] };
}

/**
 * Void an event: one still in the queue is simply dropped (it never reached the server);
 * a synced one gets a `void` item.
 */
export function voidInMatchQueue(
  q: MatchQueue,
  target: { clientEventId: string; eventId: string | null; fixtureId: string },
): MatchQueue {
  const queued = q.items.some((x) => x.op === "event" && x.clientEventId === target.clientEventId);
  if (queued)
    return {
      items: q.items.filter((x) => !(x.op === "event" && x.clientEventId === target.clientEventId)),
    };
  if (!target.eventId) return q;
  return enqueueMatchEvent(q, {
    op: "void",
    clientEventId: `void:${target.clientEventId}`,
    fixtureId: target.fixtureId,
    eventId: target.eventId,
  });
}

/** The next batch to send for one fixture (events only; voids go one by one after them). */
export function nextMatchBatch(q: MatchQueue, fixtureId: string, max = 50): QueuedMatchEvent[] {
  return q.items
    .filter(
      (x): x is Extract<MatchQueueItem, { op: "event" }> =>
        x.op === "event" && x.fixtureId === fixtureId,
    )
    .slice(0, max)
    .map((x) => x.event);
}

/** Drop what the server accepted (by `clientEventId`). */
export function markQueueSynced(q: MatchQueue, accepted: readonly string[]): MatchQueue {
  const done = new Set(accepted);
  return { items: q.items.filter((x) => !done.has(x.clientEventId)) };
}

/** What may be written to the device: ids, minutes and kinds only; no note text. */
export function persistableMatchQueue(q: MatchQueue): MatchQueue {
  return {
    items: q.items.flatMap((x): MatchQueueItem[] =>
      x.op === "event" && x.event.kind === "note"
        ? []
        : [x.op === "event" ? { ...x, event: { ...x.event, noteText: null } } : x],
    ),
  };
}

/**
 * The log the screen shows: the server's events, then the queued ones it has not seen yet
 * (matched on `clientEventId`; the server's copy wins), with queued voids applied.
 */
export function mergeMatchLog(
  server: readonly MatchLogEvent[],
  q: MatchQueue,
  fixtureId: string,
): (MatchLogEvent & { pending: boolean })[] {
  const seen = new Set(server.map((e) => e.clientEventId));
  const voided = new Set(
    q.items.flatMap((x) => (x.op === "void" && x.fixtureId === fixtureId ? [x.eventId] : [])),
  );
  const fromServer = server.map((e) => ({
    ...e,
    voidedAt: e.voidedAt ?? (voided.has(e.id) ? e.recordedAt : null),
    pending: voided.has(e.id),
  }));
  const local = q.items.flatMap((x) =>
    x.op === "event" && x.fixtureId === fixtureId && !seen.has(x.clientEventId)
      ? [{ ...x.event, id: `local:${x.clientEventId}`, voidedAt: null, pending: true }]
      : [],
  );
  return [...fromServer, ...local];
}
