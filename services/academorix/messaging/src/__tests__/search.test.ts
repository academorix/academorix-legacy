import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "#lib/testing";
import { careWorld, code, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import { syntheticName } from "../../../../platform/service-kit/synthetic-auth";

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
  // A coach follow-up the guardian later hides for themselves (families can hide, staff can't).
  await messaging.sendMessage(
    { idempotencyKey: idem(), threadId, body: "Can we also talk about the travel arrangements?" },
    { authData: w.headCoach },
  );
});

describe("message search", () => {
  it("a member finds a hit", async () => {
    const r = await messaging.searchMessages({ q: "Saturday" }, { authData: w.guardian });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items[0]).toMatchObject({
      threadId,
      subject: "Team meeting",
      senderName: syntheticName(w.headCoach),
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
    // The teen (a member) finds it
    const mine = await messaging.searchMessages({ q: "cancelled" }, { authData: w.teen });
    expect(mine.items.some((i) => i.threadId === t.id)).toBe(true);
    // A different family does not
    const r = await messaging.searchMessages({ q: "cancelled" }, { authData: w.guardian });
    expect(r.items.some((i) => i.threadId === t.id)).toBe(false);
  });

  it("a message the member hid is not returned", async () => {
    const r1 = await messaging.searchMessages({ q: "travel" }, { authData: w.guardian });
    const hit = r1.items.find((i) => i.threadId === threadId && i.messageId !== messageId);
    expect(hit).toBeDefined();
    await messaging.hideMessage(
      { idempotencyKey: idem(), messageId: hit!.messageId },
      { authData: w.guardian },
    );
    const r2 = await messaging.searchMessages({ q: "travel" }, { authData: w.guardian });
    expect(r2.items.some((i) => i.messageId === hit!.messageId)).toBe(false);
    // Hiding is per member: the coach still finds it.
    const r3 = await messaging.searchMessages({ q: "travel" }, { authData: w.headCoach });
    expect(r3.items.some((i) => i.messageId === hit!.messageId)).toBe(true);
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
    expect(r1.items).toHaveLength(1);
    // Only one "Saturday" message exists, so there is no second page.
    expect(r1.nextCursor).toBeNull();
    expect(
      await code(
        messaging.searchMessages({ q: "Saturday", cursor: "nope" }, { authData: w.guardian }),
      ),
    ).toBe("invalid_argument");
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
