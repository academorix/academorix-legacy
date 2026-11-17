// Academorix file contract:
// Purpose: realtime testing, part of this unit.
// Boundary: what realtime-testing declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { ThreadHub, type MessagingFrame, type MessagingRelay, type ThreadEvent } from "./hub";

/*
 * Test helpers for the hub without Encore: no cache, no topic. The relay is a fake that
 * delivers synchronously, standing in for "the tail pass on this instance delivered it".
 * A plain module (not a *.test.ts) so isolation.test.ts can import it without registering
 * realtime.test.ts's suites.
 */

export class FakeRelay implements MessagingRelay {
  heads = new Map<string, number>();
  watching = new Map<string, number>();
  rewound: [string, number][] = [];
  hub: ThreadHub | null = null;

  async current(room: string) {
    return this.heads.get(room) ?? 0;
  }

  watch(room: string, from: number) {
    this.watching.set(room, from);
  }

  rewind(room: string, head: number) {
    this.rewound.push([room, head]);
  }

  unwatch(room: string) {
    this.watching.delete(room);
  }

  async publish(room: string, e: ThreadEvent) {
    const seq = (this.heads.get(room) ?? 0) + 1;
    this.heads.set(room, seq);
    if (this.watching.has(room)) this.hub?.deliver(room, seq, e);
  }
}

export function setup() {
  const relay = new FakeRelay();
  const hub = new ThreadHub(relay);
  relay.hub = hub;
  const inbox = new Map<string, MessagingFrame[]>();
  const connect = async (id: string, viewer: { tenantID: string; userID: string }) => {
    inbox.set(id, []);
    await hub.open({ id, viewer, send: (f) => inbox.get(id)!.push(f) });
  };
  return { relay, hub, inbox, connect };
}
