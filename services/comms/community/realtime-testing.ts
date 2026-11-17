// Academorix file contract:
// Purpose: realtime testing, part of this unit.
// Boundary: what realtime-testing declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { CommunityViewer } from "@academorix/domain";

import { CommunityHub, type CommunityEvent, type CommunityFrame, type CommunityRelay } from "./hub";

/*
 * Test helpers for the hub without Encore: no cache, no topic. The relay is a fake that
 * delivers synchronously, standing in for "the tail pass on this instance delivered it".
 * A plain module (not a *.test.ts) so other suites can import it without registering
 * realtime.test.ts's suites.
 */

export class FakeRelay implements CommunityRelay {
  heads = new Map<string, number>();
  watching = new Map<string, number>();
  rewound: [string, number][] = [];
  hub: CommunityHub | null = null;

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

  async publish(room: string, e: CommunityEvent) {
    const seq = (this.heads.get(room) ?? 0) + 1;
    this.heads.set(room, seq);
    if (this.watching.has(room)) this.hub?.deliver(room, seq, e);
  }
}

/** A viewer with the given reach (nothing by default: a member who sees no audience). */
export const viewerOf = (userId: string, over: Partial<CommunityViewer> = {}): CommunityViewer => ({
  userId,
  staffPaths: [],
  familyPaths: [],
  childIds: [],
  selfAthleteId: null,
  blockedUserIds: new Set(),
  ...over,
});

export function setup() {
  const relay = new FakeRelay();
  const hub = new CommunityHub(relay);
  relay.hub = hub;
  const inbox = new Map<string, CommunityFrame[]>();
  const connect = async (
    id: string,
    tenantID: string,
    userID: string,
    view: CommunityViewer = viewerOf(userID),
  ) => {
    inbox.set(id, []);
    await hub.open({
      id,
      viewer: { tenantID, userID, view },
      send: (f) => inbox.get(id)!.push(f),
    });
  };
  return { relay, hub, inbox, connect };
}
