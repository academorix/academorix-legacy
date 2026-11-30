import type { RecordChangedV1 } from "../../../infra/topics";
import {
  changeFrame,
  isRecordChange,
  visibleTo,
  type LiveFrame,
  type Viewer,
} from "./filter.function";

/*
 * This instance's connections, grouped by tenant. Transport-free (the stream handler passes a
 * `send`; the relay is injected) so it is what the tests drive.
 *
 * A tenant is one relay "room": the subscription publishes each notice to `<tenantId>`, every
 * instance holding a connection for that tenant tails it, and `deliver` hands each connection
 * only what `visibleTo` allows.
 */

export interface Connection {
  id: string;
  viewer: Viewer;
  send(frame: LiveFrame): void;
}

/** The slice of `RoomRelay` the hub uses. */
export interface ChangeRelay {
  current(room: string): Promise<number>;
  watch(room: string, from: number): void;
  rewind(room: string, head: number): void;
  unwatch(room: string): void;
  publish(room: string, event: RecordChangedV1): Promise<unknown>;
}

export class ChangeHub {
  private readonly byTenant = new Map<string, Map<string, Connection>>();
  private readonly tenantOf = new Map<string, string>();

  constructor(private readonly relay: ChangeRelay) {}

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

  /** The subscription handler's half: fan a committed write out to every instance. */
  async publish(e: RecordChangedV1): Promise<void> {
    if (!isRecordChange(e)) return;
    await this.relay.publish(e.tenantId, e);
  }

  /** The relay's delivery callback: one notice for `room` (= tenant id). */
  deliver(room: string, _seq: number, e: unknown): void {
    if (!isRecordChange(e) || e.tenantId !== room) return;
    const set = this.byTenant.get(room);
    if (!set) return;
    const frame = changeFrame(e);
    for (const c of set.values()) if (visibleTo(c.viewer, e)) c.send(frame);
  }

  /** Connections held for a tenant (tests, diagnostics). */
  size(tenant: string): number {
    return this.byTenant.get(tenant)?.size ?? 0;
  }
}
