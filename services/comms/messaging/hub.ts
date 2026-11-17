// Academorix file contract:
// Purpose: This instance's connections for messaging, grouped by tenant.
// Boundary: what hub declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

/*
 * This instance's connections for messaging, grouped by tenant. Transport-free (the stream
 * handler passes a `send`; the relay is injected) so it is what the tests drive.
 *
 * A tenant is one relay "room": the subscription publishes each notice to `<tenantId>`, every
 * instance holding a connection for that tenant tails it, and `deliver` hands each connection
 * only what `recipientUserIds` allows.
 */

export interface ThreadEvent {
  /**
   * `update`: a reaction, an edit or a link preview on an existing message (2.70).
   * `delivered`: a member's device received the thread's messages (2.70).
   */
  kind: "message" | "read" | "update" | "delivered";
  threadId: string;
  messageId?: string;
  recipientUserIds: string[];
  at: string;
}

export interface MessagingFrame {
  /**
   * `hello` on connect, `message` / `read` / `update` / `delivered` per thread event, `ping` as
   * a keep-alive.
   */
  t: "hello" | "message" | "read" | "update" | "delivered" | "ping";
  threadId?: string;
  messageId?: string;
  at?: string;
}

export interface Connection {
  id: string;
  viewer: { tenantID: string; userID: string };
  send(frame: MessagingFrame): void;
}

/** The slice of `RoomRelay` the hub uses. */
export interface MessagingRelay {
  current(room: string): Promise<number>;
  watch(room: string, from: number): void;
  rewind(room: string, head: number): void;
  unwatch(room: string): void;
  publish(room: string, event: ThreadEvent): Promise<unknown>;
}

export class ThreadHub {
  private readonly byTenant = new Map<string, Map<string, Connection>>();
  private readonly tenantOf = new Map<string, string>();

  constructor(private readonly relay: MessagingRelay) {}

  /** Register a connection and start tailing its tenant from the current head. */
  async open(c: Connection): Promise<void> {
    const tenant = c.viewer.tenantID;
    let set = this.byTenant.get(tenant);
    if (!set) this.byTenant.set(tenant, (set = new Map()));
    set.set(c.id, c);
    this.tenantOf.set(c.id, tenant);
    const head = await this.relay.current(tenant);
    if (!this.byTenant.get(tenant)?.size) return; // closed while reading the head
    this.relay.watch(tenant, head + 1);
    this.relay.rewind(tenant, head);
  }

  close(id: string): void {
    const tenant = this.tenantOf.get(id);
    if (tenant === undefined) return;
    this.tenantOf.delete(id);
    const set = this.byTenant.get(tenant);
    set?.delete(id);
    if (set && set.size === 0) {
      this.byTenant.delete(tenant);
      this.relay.unwatch(tenant);
    }
  }

  /** The subscription handler's half: fan a messaging event out to every instance. */
  async publish(tenantId: string, event: ThreadEvent): Promise<void> {
    await this.relay.publish(tenantId, event);
  }

  /** The relay's delivery callback: one notice for `room` (= tenant id). */
  deliver(room: string, _seq: number, e: unknown): void {
    if (!isThreadEvent(e)) return;
    // Defense in depth: reject events that carry a mismatched tenantId.
    // The relay should never deliver these, but we validate anyway.
    const obj = e as Partial<ThreadEvent> & { tenantId?: unknown };
    if (obj.tenantId !== undefined && obj.tenantId !== room) return;

    const set = this.byTenant.get(room);
    if (!set) return;
    const frame = toFrame(e);
    if (!frame) return;
    for (const c of set.values()) if (e.recipientUserIds.includes(c.viewer.userID)) c.send(frame);
  }

  /** Connections held for a tenant (tests, diagnostics). */
  size(tenant: string): number {
    return this.byTenant.get(tenant)?.size ?? 0;
  }
}

function isThreadEvent(e: unknown): e is ThreadEvent {
  if (typeof e !== "object" || e === null) return false;
  const obj = e as Partial<ThreadEvent>;
  return (
    (obj.kind === "message" ||
      obj.kind === "read" ||
      obj.kind === "update" ||
      obj.kind === "delivered") &&
    typeof obj.threadId === "string" &&
    obj.threadId.length > 0 &&
    Array.isArray(obj.recipientUserIds) &&
    typeof obj.at === "string"
  );
}

function toFrame(e: ThreadEvent): MessagingFrame | null {
  const frame: MessagingFrame = {
    t: e.kind,
    threadId: e.threadId,
    at: e.at,
  };
  // Only message / update events carry a messageId (read / delivered events must not have it)
  if (e.kind !== "read" && e.kind !== "delivered" && e.messageId !== undefined) {
    frame.messageId = e.messageId;
  }
  return frame;
}
