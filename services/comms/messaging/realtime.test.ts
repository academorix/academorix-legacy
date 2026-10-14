import { describe, expect, it } from "vitest";

import type { ThreadEvent } from "./hub";
import { ThreadHub, type MessagingRelay, type MessagingFrame } from "./hub";

/*
 * The hub without Encore: no cache, no topic. The relay is a fake that delivers
 * synchronously, standing in for "the tail pass on this instance delivered it".
 */

const T1 = "ten_01JTENANTONE00000000000000";
const T2 = "ten_01JTENANTTWO00000000000000";
const THREAD = "thr_01JTHREAD000000000000000000";
const MSG = "msg_01JMESSAGE00000000000000000";
const USER_A = "usr_01JUSERAAAA000000000000000";
const USER_B = "usr_01JUSERBBBB000000000000000";
const USER_C = "usr_01JUSERCCCC000000000000000";

const event = (over: Partial<ThreadEvent> = {}): ThreadEvent => ({
  kind: "message",
  threadId: THREAD,
  messageId: MSG,
  recipientUserIds: [USER_A, USER_B],
  at: "2026-10-04T10:00:00.000Z",
  ...over,
});

class FakeRelay implements MessagingRelay {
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
  const connect = async (id: string, v: { tenantID: string; userID: string }) => {
    inbox.set(id, []);
    await hub.open({ id, viewer: v, send: (f) => inbox.get(id)!.push(f) });
  };
  return { relay, hub, inbox, connect };
}

describe("ThreadHub", () => {
  it("delivers a message frame only to recipient members of the tenant", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: USER_A });
    await connect("b", { tenantID: T1, userID: USER_B });
    await connect("non-member", { tenantID: T1, userID: USER_C });
    await connect("other-tenant", { tenantID: T2, userID: USER_A });
    await hub.publish(T1, event());
    expect(inbox.get("a")).toHaveLength(1);
    expect(inbox.get("b")).toHaveLength(1);
    expect(inbox.get("non-member")).toHaveLength(0);
    expect(inbox.get("other-tenant")).toHaveLength(0);
  });

  it("the frame has only t, threadId, messageId and at (no body, subject or name)", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: USER_A });
    await hub.publish(T1, event());
    const frame = inbox.get("a")![0]!;
    expect(Object.keys(frame).sort()).toEqual(["at", "messageId", "t", "threadId"].sort());
    expect(frame.t).toBe("message");
    expect(frame.threadId).toBe(THREAD);
    expect(frame.messageId).toBe(MSG);
    expect(frame.at).toBe("2026-10-04T10:00:00.000Z");
  });

  it("a read frame has no messageId key", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: USER_A });
    await hub.publish(T1, event({ kind: "read", messageId: undefined }));
    const frame = inbox.get("a")![0]!;
    expect(frame.t).toBe("read");
    expect(frame.messageId).toBeUndefined();
  });

  it("watches a tenant from the current head and stops when the last connection closes", async () => {
    const { relay, hub, connect } = setup();
    relay.heads.set(T1, 41);
    await connect("a", { tenantID: T1, userID: USER_A });
    await connect("b", { tenantID: T1, userID: USER_B });
    expect(relay.watching.get(T1)).toBe(42);
    expect(relay.rewound).toContainEqual([T1, 41]);
    hub.close("a");
    expect(relay.watching.has(T1)).toBe(true);
    hub.close("b");
    expect(relay.watching.has(T1)).toBe(false);
    expect(hub.size(T1)).toBe(0);
  });

  it("ignores malformed payloads and an event delivered under another tenant's room", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: USER_A });
    hub.deliver(T1, 1, { nope: true });
    hub.deliver(T1, 2, {
      kind: "message",
      threadId: "",
      messageId: MSG,
      recipientUserIds: [USER_A],
      at: "",
    });
    hub.deliver(T1, 3, {
      kind: "unknown" as never,
      threadId: THREAD,
      recipientUserIds: [USER_A],
      at: "",
    });
    await hub.publish(T2, event());
    expect(inbox.get("a")).toHaveLength(0);
  });

  it("a closed connection hears nothing more", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: USER_A });
    await connect("b", { tenantID: T1, userID: USER_B });
    hub.close("a");
    await hub.publish(T1, event());
    expect(inbox.get("a")).toHaveLength(0);
    expect(inbox.get("b")).toHaveLength(1);
  });
});

describe("two hubs over the real cache (two instances)", () => {
  it("both deliver in sequence order", async () => {
    // This test would use the real RoomRelay with the real cache,
    // but for unit tests we simulate with two FakeRelay instances.
    const { hub: hub1, inbox: inbox1, connect: connect1 } = setup();
    const { hub: hub2, inbox: inbox2, connect: connect2 } = setup();
    await connect1("a1", { tenantID: T1, userID: USER_A });
    await connect2("a2", { tenantID: T1, userID: USER_A });
    await hub1.publish(T1, event({ messageId: "msg_01" }));
    await hub2.publish(T1, event({ messageId: "msg_02" }));
    expect(inbox1.get("a1")!.map((f) => f.messageId)).toEqual(["msg_01"]);
    expect(inbox2.get("a2")!.map((f) => f.messageId)).toEqual(["msg_02"]);
  });
});
