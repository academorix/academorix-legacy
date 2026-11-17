// Academorix file contract:
// Purpose: hub, part of this unit.
// Boundary: what hub declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { communityVisible, type CommunityViewer } from "@academorix/domain";

/*
 * This instance's community connections, grouped by tenant. Transport-free (the stream handler
 * passes a `send`; the relay is injected) so it is what the tests drive.
 *
 * A tenant is one relay "room": the subscription publishes each notice to `<tenantId>`, every
 * instance holding a connection for that tenant tails it, and `deliver` hands a connection only
 * the notices about items its viewer may see. The check is `communityVisible`, the same rule the
 * lists use, run against the viewer snapshot the connection took when it opened (grants, family
 * links, blocks). A connection lives at most 30 minutes, so the snapshot is never older. A
 * member who can't see an item is never told it changed, which would leak that it exists.
 * The frame itself carries ids only; the client refetches through the ordinary, checked reads.
 */

export type CommunityNoticeKind = "comment" | "reaction" | "live" | "post";

/** The item a comment, reaction, post or live notice is about. */
export interface CommunityEvent {
  kind: CommunityNoticeKind;
  /** A comment or a reaction on a comment names the post or live session it sits on. */
  targetType: "post" | "live";
  targetId: string;
  /** The audience node of the item (the parent's, for comments). */
  audiencePath: string;
  /** Author of the post, or the starter of the live session: they always see their own. */
  authorUserId: string;
  /** Athletes the item features: their guardians see it whatever the audience. */
  taggedAthleteIds: string[];
  /** The member who caused it: a viewer who blocked them is not told. */
  byUserId?: string;
  /** Set for an item that only its author may see (held for approval). */
  onlyUserIds?: string[];
  at: string;
}

export interface CommunityFrame {
  /** `hello` on connect, one of the notice kinds per event, `ping` as a keep-alive. */
  t: "hello" | CommunityNoticeKind | "ping";
  targetType?: "post" | "live";
  targetId?: string;
  at?: string;
}

export interface Connection {
  id: string;
  viewer: { tenantID: string; userID: string; view: CommunityViewer };
  send(frame: CommunityFrame): void;
  /** Ends the connection (the stream handler's `stop`): the community was switched off (F6). */
  end?(): void;
}

/**
 * Not a notice: tells every instance to end its connections for the tenant. Sent when the
 * community is switched off for an academy; it carries nothing else.
 */
export interface CommunityControl {
  control: "close";
  at: string;
}

/** The slice of `RoomRelay` the hub uses. */
export interface CommunityRelay {
  current(room: string): Promise<number>;
  watch(room: string, from: number): void;
  rewind(room: string, head: number): void;
  unwatch(room: string): void;
  publish(room: string, event: CommunityEvent): Promise<unknown>;
}

export class CommunityHub {
  private readonly byTenant = new Map<string, Map<string, Connection>>();
  private readonly tenantOf = new Map<string, string>();

  constructor(private readonly relay: CommunityRelay) {}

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

  /** The subscription handler's half: fan a community event out to every instance. */
  async publish(tenantId: string, event: CommunityEvent): Promise<void> {
    await this.relay.publish(tenantId, event);
  }

  /**
   * End every connection of one tenant, on every instance (F6: the community was switched off
   * for the academy). Goes through the relay like a notice, so instances that hold connections
   * for the tenant all hear it; a reconnect is then refused by the flag gate.
   */
  async closeTenant(tenantId: string): Promise<void> {
    const control: CommunityControl = { control: "close", at: new Date().toISOString() };
    await this.relay.publish(tenantId, control as unknown as CommunityEvent);
    // This instance at once, whatever the relay does.
    this.endAll(tenantId);
  }

  private endAll(tenant: string): void {
    // Removing an entry while iterating a Map is safe: it is simply not visited again.
    for (const c of this.byTenant.get(tenant)?.values() ?? []) {
      c.end?.();
      this.close(c.id);
    }
  }

  /** The relay's delivery callback: one notice for `room` (= tenant id). */
  deliver(room: string, _seq: number, e: unknown): void {
    if (isClose(e)) {
      this.endAll(room);
      return;
    }
    if (!isCommunityEvent(e)) return;
    // Defense in depth: reject events that name another tenant (the relay never delivers these).
    const obj = e as CommunityEvent & { tenantId?: unknown };
    if (obj.tenantId !== undefined && obj.tenantId !== room) return;
    const set = this.byTenant.get(room);
    if (!set) return;
    const frame: CommunityFrame = {
      t: e.kind,
      targetType: e.targetType,
      targetId: e.targetId,
      at: e.at,
    };
    const now = new Date();
    for (const c of set.values()) if (mayHear(c, e, now)) c.send(frame);
  }

  /** Connections held for a tenant (tests, diagnostics). */
  size(tenant: string): number {
    return this.byTenant.get(tenant)?.size ?? 0;
  }
}

/** Whether this connection's viewer may be told about the event: they can see the item. */
export function mayHear(c: Connection, e: CommunityEvent, now: Date): boolean {
  const { userID, view } = c.viewer;
  if (e.onlyUserIds && !e.onlyUserIds.includes(userID)) return false;
  if (e.byUserId && e.byUserId !== userID && view.blockedUserIds.has(e.byUserId)) return false;
  return communityVisible(
    {
      state: "published",
      authorUserId: e.authorUserId,
      audiencePath: e.audiencePath,
      taggedAthleteIds: e.taggedAthleteIds,
    },
    view,
    now,
  );
}

const isClose = (e: unknown): e is CommunityControl =>
  typeof e === "object" && e !== null && (e as Partial<CommunityControl>).control === "close";

function isCommunityEvent(e: unknown): e is CommunityEvent {
  if (typeof e !== "object" || e === null) return false;
  const o = e as Partial<CommunityEvent>;
  return (
    (o.kind === "comment" || o.kind === "reaction" || o.kind === "live" || o.kind === "post") &&
    (o.targetType === "post" || o.targetType === "live") &&
    typeof o.targetId === "string" &&
    o.targetId.length > 0 &&
    typeof o.audiencePath === "string" &&
    typeof o.authorUserId === "string" &&
    Array.isArray(o.taggedAthleteIds) &&
    typeof o.at === "string"
  );
}
