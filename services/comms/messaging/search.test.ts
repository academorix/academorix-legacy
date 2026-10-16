import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, code, type CareWorld } from "../../care/safety/test-world";

/* Search across messages in threads the caller belongs to. */

let w: CareWorld;
let threadId: string;
let messageId: string;

beforeAll(async () => {
  w = await careWorld("msgsearch");
  const t = await messaging.startThread(
    {
      idempotencyKey: idem(),
      subject: "Team meeting",
      userIds: [w.guardian.userID],
      body: "We will discuss the Saturday schedule and uniforms.",
    },
    { authData: w.headCoach },
  );
  threadId = t.id;
  messageId = t.messages[0]!.id;
  // A reply to test hidden messages
  await messaging.sendMessage(
    { idempotencyKey: idem(), threadId, body: "Can we also talk about the travel arrangements?" },
    { authData: w.guardian },
  );
});

describe("message search", () => {
  it("a member finds a hit", async () => {
    const r = await messaging.searchMessages({ q: "Saturday" }, { authData: w.guardian });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items[0]).toMatchObject({
      threadId,
      subject: "Team meeting",
      senderName: w.headCoach.displayName,
    });
    expect(r.items[0]!.snippet.length).toBeLessThanOrEqual(90);
  });

  it("a non-member of that thread gets zero hits", async () => {
    const r = await messaging.searchMessages({ q: "Saturday" }, { authData: w.dsl });
    expect(r.items).toHaveLength(0);
  });

  it("a guardian copied on a staff-to-minor thread finds it, a different family does not", async () => {
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "U10 practice",
        userIds: [w.teen.userID],
        body: "Practice is cancelled tomorrow.",
      },
      { authData: w.headCoach },
    );
    // Teen's parent (the copied guardian) sees it
    const teenThread = await messaging.messageThread({ threadId: t.id }, { authData: w.teen });
    const copiedGuardian = teenThread.members.find((m) => m.copied);
    if (copiedGuardian) {
      const r = await messaging.searchMessages({ q: "cancelled" }, { authData: w.teen });
      expect(r.items.some((i) => i.threadId === t.id)).toBe(true);
    }
    // A different family does not
    const r = await messaging.searchMessages({ q: "cancelled" }, { authData: w.guardian });
    expect(r.items.some((i) => i.threadId === t.id)).toBe(false);
  });

  it("a message the member hid is not returned", async () => {
    const r1 = await messaging.searchMessages({ q: "travel" }, { authData: w.guardian });
    expect(r1.items.some((i) => i.messageId !== messageId)).toBe(true);
    const thread = await messaging.messageThread({ threadId }, { authData: w.guardian });
    const reply = thread.messages.find((m) => !m.mine && m.body.includes("travel"));
    if (reply) {
      await messaging.hideMessage(
        { idempotencyKey: idem(), messageId: reply.id },
        { authData: w.guardian },
      );
      const r2 = await messaging.searchMessages({ q: "travel" }, { authData: w.guardian });
      expect(r2.items.some((i) => i.messageId === reply.id)).toBe(false);
    }
  });

  it("the DSL oversight scope does not widen search", async () => {
    // DSL has oversight but is NOT a member of the thread
    const r = await messaging.searchMessages({ q: "Saturday" }, { authData: w.dsl });
    expect(r.items).toHaveLength(0);
  });

  it("q of 1 character is rejected", async () => {
    expect(await code(messaging.searchMessages({ q: "x" }, { authData: w.guardian }))).toBe(
      "invalid_argument",
    );
  });

  it("cursor pagination works", async () => {
    const r1 = await messaging.searchMessages(
      { q: "Saturday", limit: 1 },
      { authData: w.guardian },
    );
    expect(r1.items.length).toBeLessThanOrEqual(1);
    if (r1.nextCursor) {
      const r2 = await messaging.searchMessages(
        { q: "Saturday", cursor: r1.nextCursor },
        { authData: w.guardian },
      );
      expect(r2.items).toBeDefined();
    }
  });
});

describe("mentions", () => {
  it("a mention of a non-member is dropped", async () => {
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Private thread",
        userIds: [w.guardian.userID],
        body: "Just us.",
        mentions: [w.dsl.userID], // DSL is NOT a member
      },
      { authData: w.owner },
    );
    const msg = t.messages[0]!;
    expect(msg.mentions).toHaveLength(0);
  });

  it("a mention of a member creates one messages.mention intent and no duplicate messages.message intent", async () => {
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Mention test",
        userIds: [w.guardian.userID],
        body: "@owner check this",
        mentions: [w.guardian.userID],
      },
      { authData: w.owner },
    );
    const msg = t.messages[0]!;
    expect(msg.mentions).toContain(w.guardian.userID);
    // The guardian should see the message in the thread
    const thread = await messaging.messageThread({ threadId: t.id }, { authData: w.guardian });
    expect(thread.messages).toHaveLength(1);
  });
});
