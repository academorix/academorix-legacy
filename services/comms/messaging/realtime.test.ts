import { describe, expect, it } from "vitest";

import type { ThreadEvent } from "./hub";
import { ThreadHub, type MessagingFrame, type Connection, type MessagingRelay } from "./hub";

/*
 * The hub without Encore: no cache, no topic. The relay is a fake that
 * delivers synchronously, standing in for "the tail pass on this instance delivered it".
 */

const T1 = "ten_01JTENANTONE00000000000000";
const T2 = "ten_01JTENANTTWO00000000000000";

const U1 = "usr_01JUSER1000000000000000000";
const U2 = "usr_01JUSER2000000000000000000";
const U3 = "usr_01JUSER3000000000000000000";

const event = (over: Partial<ThreadEvent> = {}): ThreadEvent => ({
  kind: "message",
  threadId: "thr_01JTHREAD1000000000000000",
  messageId: "msg_01JMESSAGE000000000000000",
  recipientUserIds: [U1],
  at: "2026-10-15T10:00:00.000Z",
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
  const connect = async (id: string, viewer: { tenantID: string; userID: string }) => {
    inbox.set(id, []);
    await hub.open({ id, viewer, send: (f) => inbox.get(id)!.push(f) });
  };
  return { relay, hub, inbox, connect };
}

describe("ThreadHub", () => {
  it("delivers a message frame only to thread members of the same tenant", async () => {
    const { hub, inbox, connect } = setup();
    await connect("member1", { tenantID: T1, userID: U1 });
    await connect("member2", { tenantID: T1, userID: U2 });
    await connect("non-member", { tenantID: T1, userID: U3 });
    await connect("other-tenant", { tenantID: T2, userID: U1 });

    await hub.publish(T1, event({ recipientUserIds: [U1, U2] }));

    expect(inbox.get("member1")).toHaveLength(1);
    expect(inbox.get("member2")).toHaveLength(1);
    expect(inbox.get("non-member")).toHaveLength(0);
    expect(inbox.get("other-tenant")).toHaveLength(0);
  });

  it("delivers a read frame (no messageId) with exact frame key set", async () => {
    const { hub, inbox, connect } = setup();
    await connect("reader", { tenantID: T1, userID: U1 });

    await hub.publish(
      T1,
      event({
        kind: "read",
        messageId: undefined,
        recipientUserIds: [U1],
      }),
    );

    const frames = inbox.get("reader");
    expect(frames).toHaveLength(1);
    const frame = frames![0]!;
    // Exact key set: t, threadId, at (no messageId)
    expect(frame).toEqual({
      t: "read",
      threadId: "thr_01JTHREAD1000000000000000",
      at: "2026-10-15T10:00:00.000Z",
    });
    expect(frame).not.toHaveProperty("messageId");
  });

  it("delivers a message frame with messageId when present", async () => {
    const { hub, inbox, connect } = setup();
    await connect("recipient", { tenantID: T1, userID: U1 });

    await hub.publish(
      T1,
      event({
        kind: "message",
        messageId: "msg_01JMESSAGE000000000000000",
        recipientUserIds: [U1],
      }),
    );

    const frames = inbox.get("recipient");
    expect(frames).toHaveLength(1);
    const frame = frames![0]!;
    // Message frame: t, threadId, messageId, at
    expect(frame).toEqual({
      t: "message",
      threadId: "thr_01JTHREAD1000000000000000",
      messageId: "msg_01JMESSAGE000000000000000",
      at: "2026-10-15T10:00:00.000Z",
    });
  });

  it("watches a tenant from the current head and stops when the last connection closes", async () => {
    const { relay, hub, connect } = setup();
    relay.heads.set(T1, 41);

    await connect("a", { tenantID: T1, userID: U1 });
    await connect("b", { tenantID: T1, userID: U2 });

    expect(relay.watching.get(T1)).toBe(42);
    expect(relay.rewound).toContainEqual([T1, 41]);

    hub.close("a");
    expect(relay.watching.has(T1)).toBe(true);

    hub.close("b");
    expect(relay.watching.has(T1)).toBe(false);
    expect(hub.size(T1)).toBe(0);
  });

  it("two hubs both deliver in sequence order (local publish + relay tail)", async () => {
    const { relay, hub, inbox, connect } = setup();

    // Two connections for the same tenant (simulate two server instances)
    await connect("device1", { tenantID: T1, userID: U1 });
    await connect("device2", { tenantID: T1, userID: U1 });

    // First event via local publish
    await hub.publish(
      T1,
      event({
        kind: "message",
        threadId: "thr_01JTHREAD1000000000000000",
        messageId: "msg_01JMESSAGE000000000000001",
        recipientUserIds: [U1],
        at: "2026-10-15T10:00:01.000Z",
      }),
    );

    // Second event delivered via relay tail (different thread)
    relay.hub?.deliver(
      T1,
      2,
      event({
        kind: "message",
        threadId: "thr_01JTHREAD1000000000000000",
        messageId: "msg_01JMESSAGE000000000000002",
        recipientUserIds: [U1],
        at: "2026-10-15T10:00:02.000Z",
      }),
    );

    // Both devices received both events in order
    expect(inbox.get("device1")).toHaveLength(2);
    expect(inbox.get("device2")).toHaveLength(2);
    expect(inbox.get("device1")![0]!.messageId).toBe("msg_01JMESSAGE000000000000001");
    expect(inbox.get("device1")![1]!.messageId).toBe("msg_01JMESSAGE000000000000002");
  });

  it("ignores malformed payloads and an event delivered under another tenant's room", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: U1 });

    hub.deliver(T1, 1, { nope: true });
    hub.deliver(T1, 2, event({ tenantId: T2 } as unknown as ThreadEvent));
    hub.deliver(T1, 3, { kind: "invalid" } as unknown as ThreadEvent);

    expect(inbox.get("a")).toHaveLength(0);
  });

  it("a closed connection hears nothing more", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", { tenantID: T1, userID: U1 });
    await connect("b", { tenantID: T1, userID: U2 });

    hub.close("a");

    await hub.publish(T1, event({ recipientUserIds: [U1, U2] }));

    expect(inbox.get("a")).toHaveLength(0);
    expect(inbox.get("b")).toHaveLength(1);
  });

  it("sender's other devices are included in recipients", async () => {
    const { hub, inbox, connect } = setup();
    // Sender on device1
    await connect("sender-device1", { tenantID: T1, userID: U1 });
    // Sender's other device
    await connect("sender-device2", { tenantID: T1, userID: U1 });
    // Another member
    await connect("member", { tenantID: T1, userID: U2 });

    await hub.publish(
      T1,
      event({
        kind: "message",
        recipientUserIds: [U1, U2], // All members, including sender
      }),
    );

    // All of sender's devices + other members
    expect(inbox.get("sender-device1")).toHaveLength(1);
    expect(inbox.get("sender-device2")).toHaveLength(1);
    expect(inbox.get("member")).toHaveLength(1);
  });
});

describe("frame format", () => {
  it("message frame contains only t, threadId, messageId, at", async () => {
    const { hub, inbox, connect } = setup();
    await connect("recipient", { tenantID: T1, userID: U1 });

    await hub.publish(
      T1,
      event({
        kind: "message",
        threadId: "thr_01JTHREAD1000000000000000",
        messageId: "msg_01JMESSAGE000000000000123",
        recipientUserIds: [U1],
        at: "2026-10-15T12:34:56.789Z",
      }),
    );

    const frame = inbox.get("recipient")![0]!;
    const keys = Object.keys(frame).sort();
    expect(keys).toEqual(["at", "messageId", "t", "threadId"]);

    // No PII fields
    expect(frame).not.toHaveProperty("body");
    expect(frame).not.toHaveProperty("subject");
    expect(frame).not.toHaveProperty("senderName");
    expect(frame).not.toHaveProperty("attachments");
  });

  it("read frame contains only t, threadId, at", async () => {
    const { hub, inbox, connect } = setup();
    await connect("recipient", { tenantID: T1, userID: U1 });

    await hub.publish(
      T1,
      event({
        kind: "read",
        threadId: "thr_01JTHREAD1000000000000000",
        recipientUserIds: [U1],
        at: "2026-10-15T12:34:56.789Z",
      }),
    );

    const frame = inbox.get("recipient")![0]!;
    const keys = Object.keys(frame).sort();
    expect(keys).toEqual(["at", "t", "threadId"]);

    // No messageId on read frames
    expect(frame).not.toHaveProperty("messageId");
  });
});
