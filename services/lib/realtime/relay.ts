import { randomUUID } from "node:crypto";

import log from "encore.dev/log";
import type { IntKeyspace, StructKeyspace } from "encore.dev/storage/cache";

/*
 * Room fan-out across instances (spec 047, criteria 3.2 / 3.4) — "a socket only knows its own
 * instance".
 *
 * An Encore `Subscription` is a competing consumer: each message reaches ONE instance of the
 * subscribing service, not all of them. So the topic alone cannot broadcast. The relay uses it
 * as the durable hop and the shared cache as the broadcast medium:
 *
 *   publish(room, e)   seq = INCR <room>/seq      (the Room Sequence; cache = one region)
 *                      deliver locally at once     (own sockets never wait)
 *                      topic.publish({room, seq, origin, payload})
 *   subscription       log[<room>/<seq>] = entry   (any one instance; 60 s TTL)
 *   every instance     tails the log of the rooms it holds sockets for (100 ms), delivering
 *                      entries in seq order; own entries are already buffered
 *
 * Delivery per room is strictly in seq order and at most once per instance; a gap (an event
 * whose publish failed, or whose log entry expired) is skipped after `GAP_MS`. A failed publish
 * still reaches this instance's sockets — the caller marks the Room `partial` (3.4).
 */

export interface RelayKey {
  room: string;
}
export interface RelayLogKey {
  room: string;
  seq: number;
}
export interface RelayEntry {
  origin: string;
  payload: string;
}

/** The topic message (each service's `events.ts` declares its own Topic of this shape). */
export interface RelayMessage {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

export interface RelayStores {
  seq: IntKeyspace<RelayKey>;
  log: StructKeyspace<RelayLogKey, RelayEntry>;
}

export const TAIL_MS = 100;
export const GAP_MS = 1_500;
const MAX_FETCH = 200;

interface RoomCursor {
  /** Next seq to deliver. */
  next: number;
  buffered: Map<number, unknown>;
  gapSince: number | null;
}

export interface PublishResult {
  seq: number;
  /** False when the cross-instance hop failed: only this instance's sockets got the event. */
  fannedOut: boolean;
}

export class RoomRelay<E> {
  readonly instanceId = randomUUID();
  private rooms = new Map<string, RoomCursor>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(
    private readonly stores: RelayStores,
    private readonly publishMessage: (m: RelayMessage) => Promise<unknown>,
    private readonly deliver: (room: string, seq: number, event: E) => void,
    private readonly now: () => number = Date.now,
    private readonly autoTail = true,
  ) {}

  /** Start delivering `room` from seq `from` (inclusive). Idempotent; keeps an older cursor. */
  watch(room: string, from: number): void {
    const c = this.rooms.get(room);
    if (c) {
      if (from < c.next) c.next = Math.max(1, from);
    } else this.rooms.set(room, { next: Math.max(1, from), buffered: new Map(), gapSince: null });
    if (this.autoTail && !this.timer) {
      this.timer = setInterval(() => void this.tick(), TAIL_MS);
      (this.timer as { unref?: () => void }).unref?.();
    }
  }

  unwatch(room: string): void {
    this.rooms.delete(room);
    if (!this.rooms.size && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * The room's sequence restarted below this instance's cursor (its key expired or was
   * evicted): without this the cursor would wait for numbers the counter already passed.
   * Pass the current head; a cursor ahead of `head + 1` moves back to it.
   */
  rewind(room: string, head: number): void {
    const c = this.rooms.get(room);
    if (!c || c.next <= head + 1) return;
    c.next = Math.max(1, head + 1);
    c.buffered.clear();
    c.gapSince = null;
  }

  watched(): string[] {
    return [...this.rooms.keys()];
  }

  /** The room's current sequence (0 when nothing was ever published). */
  async current(room: string): Promise<number> {
    return (await this.stores.seq.get({ room })) ?? 0;
  }

  /** Allocate a seq, deliver locally, fan out. Throws only when the cache is down. */
  async publish(room: string, event: E): Promise<PublishResult> {
    const seq = await this.stores.seq.increment({ room }, 1);
    const c = this.rooms.get(room);
    if (c && seq >= c.next) {
      c.buffered.set(seq, event);
      this.drain(room, c);
    }
    try {
      await this.publishMessage({
        room,
        seq,
        origin: this.instanceId,
        payload: JSON.stringify(event),
      });
      return { seq, fannedOut: true };
    } catch (e) {
      log.warn("realtime fan-out publish failed; local delivery only", { error: String(e) });
      return { seq, fannedOut: false };
    }
  }

  /** The subscription handler: make a published event visible to every instance. */
  async materialize(m: RelayMessage): Promise<void> {
    await this.stores.log.set(
      { room: m.room, seq: m.seq },
      { origin: m.origin, payload: m.payload },
    );
  }

  /** One tail pass over the watched rooms (the timer calls it; tests call it directly). */
  async tick(): Promise<void> {
    if (this.ticking || !this.rooms.size) return;
    this.ticking = true;
    try {
      const rooms = [...this.rooms.keys()];
      const seqs = await this.stores.seq.multiGet(...rooms.map((room) => ({ room })));
      for (let i = 0; i < rooms.length; i++) {
        const room = rooms[i]!;
        const c = this.rooms.get(room);
        const head = seqs[i] ?? 0;
        if (!c || head < c.next) continue;
        const want: number[] = [];
        for (let s = c.next; s <= head && want.length < MAX_FETCH; s++)
          if (!c.buffered.has(s)) want.push(s);
        if (want.length) {
          const got = await this.stores.log.multiGet(...want.map((seq) => ({ room, seq })));
          want.forEach((seq, k) => {
            const e = got[k];
            if (!e) return;
            if (e.origin === this.instanceId) c.buffered.set(seq, SKIP);
            else c.buffered.set(seq, JSON.parse(e.payload) as E);
          });
        }
        this.drain(room, c, head);
      }
    } catch (e) {
      log.warn("realtime tail failed", { error: String(e) });
    } finally {
      this.ticking = false;
    }
  }

  private drain(room: string, c: RoomCursor, head = 0): void {
    for (;;) {
      if (c.buffered.has(c.next)) {
        const ev = c.buffered.get(c.next);
        c.buffered.delete(c.next);
        const seq = c.next++;
        c.gapSince = null;
        if (ev !== SKIP) this.deliver(room, seq, ev as E);
        continue;
      }
      // A hole below the head (or below something buffered): wait, then skip it.
      const ahead = head >= c.next || [...c.buffered.keys()].some((s) => s > c.next);
      if (!ahead) return;
      const t = this.now();
      if (c.gapSince === null) c.gapSince = t;
      if (t - c.gapSince < GAP_MS) return;
      c.next++;
      c.gapSince = null;
    }
  }
}

/**
 * Send on an Encore stream without letting a closing socket throw into the caller. The
 * runtime's `send` is typed as a Promise but returns synchronously (and may throw) at runtime,
 * so both shapes are handled.
 */
export function safeSend(send: () => unknown): void {
  try {
    const r = send() as Promise<unknown> | undefined;
    if (r && typeof r.catch === "function") r.catch(() => undefined);
  } catch {
    // the socket is closing; the read loop ends and the hub cleans up
  }
}

/** Own events already delivered from the publish path. */
const SKIP = Symbol("skip");
