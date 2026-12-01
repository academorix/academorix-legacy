/**
 * Inbound replies are never lost (ACA-2889, CTO ruling 30 Nov 2026, 22d r4 w4fix follow-up).
 *
 * A family's reply (WhatsApp today) may be safeguarding evidence. While the `messages` module is
 * closed for the academy (a stored OFF, the global kill switch, or nothing known under
 * `whenUnknown: "closed"`), a reply is HELD in the dead-letter table (migration 9) instead of being
 * acknowledged and dropped; nothing is shown to anyone and nobody is notified. When the gate is
 * open again (the next inbound reply for the academy, or the `messaging-inbound-replay` sweep) the
 * held replies are REPLAYED into their threads through the same insert path as a live reply:
 *
 * 1. Closed: the reply is held (the thread the live path would choose, kept with it), never
 *    appended. A reply the live path would drop anyway (no direct thread, invalid text) is dropped.
 * 2. Idempotent, keyed by the provider message id: a provider id already held (pending or replayed)
 *    is never held again and never appended live again; a live reply's provider id is remembered
 *    too (a row with no body), so a redelivery of an appended reply after the gate closes is not
 *    held and replayed a second time.
 * 3. Replay is in received order (received time, then held time, then id) and happens once: each
 *    replayed reply is marked in the same transaction as its message is written.
 * 4. Open: everything held is replayed BEFORE the live reply, so the thread reads in order.
 * 5. A held reply that has no thread to go to now stays held (kept until its retention) and never
 *    blocks the replies after it.
 * 6. One automatic reply (ACA-2889 follow-up, CTO 30 Nov), at most once per sender per 24 hours
 *    (rolling, per academy), and ONLY while the gate is closed by the academy's own stored OFF
 *    (the shared gate's reason "academy_off", inboundGate): never during an outage, an unknown
 *    state, the global kill switch, or an OFF that is only a default. Only a reply held now gets
 *    one (a duplicate, or a reply with no thread to go to, gets none). The held row itself is the
 *    ledger (`auto_replied_at`, written with the hold in one transaction under the academy's
 *    inbound lock, never changed after); the send goes out after the commit on the channel the
 *    reply came in on, with one idempotency key per sender and window (autoReplyKey). Generic
 *    words only (no child's name): the notifications text catalogue holds them.
 *
 * This file is the rules only, free of Encore and the database, so plain Vitest holds each one
 * (inbound-replay.test.ts); whatsapp-inbound.ts supplies the store (one academy, one transaction,
 * RLS) and the gate. The store is always ONE academy's: tenant isolation is the store's (RLS ENABLE
 * + FORCE, tested in the Encore suite inbound-dead-letter.test.ts).
 */

import type { ModuleVerdict } from "../../../../../../platform/service-kit/flag-answer";

/** Why the academy's gate is closed, as the shared gate's reason tells it (rule 6). */
export type ClosedBy =
  /** The academy's own stored OFF, read from the store now: the only one that auto-replies. */
  | "academy_off"
  /** The global kill switch (stored, or last known engaged / never known while config is down). */
  | "kill_switch"
  /** Nothing known for the academy while config can't answer (`whenUnknown: "closed"`). */
  | "unknown"
  /** Config can't answer: the last-known or the catalogue default answer is off. */
  | "outage"
  /** The store answered off, but not by the academy's own OFF (a default, the business type). */
  | "off";

/** The academy's gate as the inbound path reads it. */
export type InboundGate = { open: true } | { open: false; closedBy: ClosedBy };

/** The shared gate's verdict (flag-answer.ts moduleDecision) as the inbound path reads it. */
export function inboundGate(v: ModuleVerdict): InboundGate {
  if (v.on) return { open: true };
  switch (v.reason) {
    case "academy_off":
      return { open: false, closedBy: "academy_off" };
    case "kill_switch":
      return { open: false, closedBy: "kill_switch" };
    case "when_unknown_closed":
      return { open: false, closedBy: "unknown" };
    case "last_known":
    case "catalogue_default":
      return { open: false, closedBy: "outage" };
    case "store":
    case "core":
      return { open: false, closedBy: "off" };
  }
}

/** The automatic reply's window (rule 6): at most one per sender per this long, rolling. */
export const AUTO_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Whether a closed gate answers a held reply automatically at all (rule 6). */
export const autoReplies = (gate: InboundGate): boolean =>
  !gate.open && gate.closedBy === "academy_off";

/**
 * The idempotency key of one automatic reply: the sender and the start of their window (the time
 * the reply was decided), so a retried send of the same reply is one send, and a new window a new
 * one. Ids and a time only.
 */
export const autoReplyKey = (senderUserId: string, at: Date): string =>
  `auto-reply:${senderUserId}:${at.getTime()}`;

/** An automatic reply decided with a hold (rule 6), to send once the transaction has committed. */
export interface AutoReply {
  senderUserId: string;
  /** When it was decided: the start of the sender's 24-hour window. */
  at: Date;
  idempotencyKey: string;
}

/** One inbound reply as the provider delivered it. */
export interface InboundReply {
  /** The provider's message id (`whatsapp:<id or hash>`): the idempotency key. */
  providerMessageId: string;
  senderUserId: string;
  text: string;
  /** When the provider received it: the message's sent time, and the replay order. */
  receivedAt: Date;
}

/** A reply held in the dead-letter table and not replayed yet. */
export interface HeldReply extends InboundReply {
  /** The row's id: the id the reply takes as a message when it is replayed. */
  id: string;
  /** The thread chosen when the reply arrived (null when none was kept). */
  threadId: string | null;
  /** When it was held: the tie-break after the received time. */
  heldAt: Date;
}

/**
 * One academy's inbound store inside one transaction. `T` is where a reply goes (the adapter's
 * thread and member), `P` what an append yields (the notification intents).
 */
export interface InboundStore<T, P> {
  /**
   * Where the reply goes now: the pinned thread when the sender may still write to it, else the
   * sender's latest direct thread. Null when there is none, or the text is invalid.
   */
  resolve(reply: InboundReply, pinnedThreadId: string | null): Promise<T | null>;
  /**
   * Holds the reply; false when a reply with its provider id is already held (or replayed).
   * `autoReplyAt` (rule 6) is kept with it: the sender's automatic reply was decided then.
   */
  hold(reply: InboundReply, target: T, autoReplyAt: Date | null): Promise<boolean>;
  /** Whether the sender got an automatic reply in this academy after `since` (rule 6). */
  autoRepliedSince(senderUserId: string, since: Date): Promise<boolean>;
  /** Whether a reply with this provider id was ever held (pending or replayed). */
  seen(providerMessageId: string): Promise<boolean>;
  /** The held replies not replayed yet, in any order. */
  pending(): Promise<HeldReply[]>;
  /** The live insert path: appends the reply to its thread (`heldId`: the id it takes, a replay). */
  append(reply: InboundReply, target: T, heldId: string | null): Promise<P>;
  /** Remembers a live reply's provider id (no body), in the append's transaction. */
  remember(reply: InboundReply, target: T): Promise<void>;
  /** Marks a held reply replayed (its body cleared), in the append's transaction. */
  markReplayed(heldId: string): Promise<void>;
  /** Records one replay round for the academy (ids and counts only), when it placed any. */
  noteReplayed(count: number, waiting: number): Promise<void>;
}

/** The academy's gate and a way to run work in one transaction of its store. */
export interface InboundPort<T, P> {
  /** The academy's own answer from the shared messaging gate (no member's override), with why. */
  gate(): Promise<InboundGate>;
  /** The time now (the automatic reply's window, rule 6). */
  now(): Date;
  /** Runs `work` in one transaction of the academy's store. */
  transaction<R>(work: (store: InboundStore<T, P>) => Promise<R>): Promise<R>;
}

/** What happened to the live reply. */
export type LiveOutcome = "held" | "appended" | "duplicate" | "dropped";

/** One replay round: what was appended (in order) and how many held replies still wait. */
export interface ReplayResult<P> {
  placed: P[];
  waiting: number;
}

/** What one inbound reply led to. */
export interface InboundResult<P> extends ReplayResult<P> {
  /** Whether the academy's gate was open. */
  open: boolean;
  live: LiveOutcome;
  /** How many held replies this call replayed (the first of `placed`). */
  replayed: number;
  /** The automatic reply to send once committed (rule 6), or null. */
  autoReply: AutoReply | null;
}

/** Held replies in received order: received time, then held time, then id. */
export function replayOrder(rows: readonly HeldReply[]): HeldReply[] {
  return [...rows].sort(
    (a, b) =>
      a.receivedAt.getTime() - b.receivedAt.getTime() ||
      a.heldAt.getTime() - b.heldAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Replays every held reply that has a thread to go to, in received order, each exactly once
 * (rules 3 and 5). Runs inside the caller's transaction, so the marks and the messages commit
 * together.
 */
export async function replayHeld<T, P>(store: InboundStore<T, P>): Promise<ReplayResult<P>> {
  const placed: P[] = [];
  let waiting = 0;
  for (const held of replayOrder(await store.pending())) {
    const target = await store.resolve(held, held.threadId);
    if (!target) {
      waiting++;
      continue;
    }
    placed.push(await store.append(held, target, held.id));
    await store.markReplayed(held.id);
  }
  if (placed.length > 0) await store.noteReplayed(placed.length, waiting);
  return { placed, waiting };
}

/**
 * One inbound reply (rules 1, 2 and 4). Closed: held, never appended. Open: the held replies first,
 * then the live one unless its provider id was ever seen. `liveAlreadyHandled` is the adapter's
 * best-effort redelivery cache: the live one is neither held nor appended (held replies are still
 * replayed when open).
 */
export async function receiveInbound<T, P>(
  port: InboundPort<T, P>,
  reply: InboundReply,
  liveAlreadyHandled = false,
): Promise<InboundResult<P>> {
  const gate = await port.gate();
  if (!gate.open)
    return port.transaction<InboundResult<P>>(async (store) => {
      const closed = { open: false, replayed: 0, placed: [], waiting: 0, autoReply: null };
      if (liveAlreadyHandled) return { ...closed, live: "duplicate" };
      const target = await store.resolve(reply, null);
      if (!target) return { ...closed, live: "dropped" };
      // Rule 6: decided inside the transaction (the academy's inbound lock), from the ledger.
      const at = port.now();
      const due =
        autoReplies(gate) &&
        !(await store.autoRepliedSince(
          reply.senderUserId,
          new Date(at.getTime() - AUTO_REPLY_WINDOW_MS),
        ));
      if (!(await store.hold(reply, target, due ? at : null)))
        return { ...closed, live: "duplicate" };
      return {
        ...closed,
        live: "held",
        autoReply: due
          ? {
              senderUserId: reply.senderUserId,
              at,
              idempotencyKey: autoReplyKey(reply.senderUserId, at),
            }
          : null,
      };
    });
  return port.transaction<InboundResult<P>>(async (store) => {
    const { placed, waiting } = await replayHeld(store);
    const replayed = placed.length;
    const open = { open: true, replayed, placed, waiting, autoReply: null };
    if (liveAlreadyHandled || (await store.seen(reply.providerMessageId)))
      return { ...open, live: "duplicate" };
    const target = await store.resolve(reply, null);
    if (!target) return { ...open, live: "dropped" };
    placed.push(await store.append(reply, target, null));
    await store.remember(reply, target);
    return { ...open, live: "appended" };
  });
}

/**
 * The sweep for one academy: nothing to do when nothing is held; held replies stay held while the
 * gate is closed; else they are replayed. Returns null when the gate was closed.
 */
export async function sweepAcademy<T, P>(
  port: InboundPort<T, P>,
  heldCount: () => Promise<number>,
): Promise<ReplayResult<P> | null> {
  if ((await heldCount()) === 0) return { placed: [], waiting: 0 };
  if (!(await port.gate()).open) return null;
  return port.transaction((store) => replayHeld(store));
}
