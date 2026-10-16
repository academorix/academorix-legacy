import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";

/*
 * Inbox nudges, per recipient. A nudge carries ids only (`threadId`); the client refetches the
 * inbox / thread through the API, which applies the real read checks (guardian copy, oversight).
 * Room = `<tenant>:<user>`, so a socket only ever hears its own caller's room — tenant and user
 * come from AuthData in `stream.ts`, never from the client. Fan-out is `platform/live`'s pattern
 * minus the topic: the publish path writes the shared-cache log directly, every instance with a
 * socket for the room tails it.
 */

export interface Nudge {
  threadId: string;
}
export interface MessagingFrame {
  /** `hello` on connect, `message` per nudge, `ping` as a keep-alive. */
  t: "hello" | "message" | "ping";
  threadId?: string;
}

type Send = (f: MessagingFrame) => void;
const sockets = new Map<string, Map<string, Send>>();

export const roomOf = (tenantId: string, userId: string) => `${tenantId}:${userId}`;

export const relay: RoomRelay<Nudge> = new RoomRelay<Nudge>(
  { seq: relaySeq, log: relayLog },
  (m: RelayMessage) => relay.materialize(m),
  (room, _seq, n) => {
    for (const send of sockets.get(room)?.values() ?? [])
      send({ t: "message", threadId: n.threadId });
  },
);

export async function open(room: string, id: string, send: Send): Promise<void> {
  let set = sockets.get(room);
  if (!set) sockets.set(room, (set = new Map()));
  set.set(id, send);
  const head = await relay.current(room);
  if (!sockets.get(room)?.size) return; // closed while reading the head
  relay.watch(room, head + 1);
  relay.rewind(room, head);
}

export function close(room: string, id: string): void {
  const set = sockets.get(room);
  set?.delete(id);
  if (set && set.size === 0) {
    sockets.delete(room);
    relay.unwatch(room);
  }
}

/** Tell each recipient's open sockets to refetch; a failure never fails the committed write. */
export async function nudge(
  tenantId: string,
  userIds: readonly string[],
  threadId: string,
): Promise<void> {
  await Promise.allSettled(
    [...new Set(userIds)].map((u) => relay.publish(roomOf(tenantId, u), { threadId })),
  );
}
