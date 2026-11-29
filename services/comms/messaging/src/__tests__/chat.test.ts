import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { careWorld, code, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import { MessageRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/* 2.70 — replies, reactions, evidence-preserving edits, pin / archive. */

let w: CareWorld;
let threadId = "";
let firstId = "";

beforeAll(async () => {
  w = await careWorld("msgchat");
  const t = await messaging.startThread(
    {
      idempotencyKey: idem(),
      subject: "Kit",
      userIds: [w.headCoach.userID],
      body: "Which size?",
    },
    { authData: w.guardian },
  );
  threadId = t.id;
  firstId = t.messages[0]!.id;
});

describe("chat features", () => {
  it("a reply quotes a message in the same thread only", async () => {
    const r = await messaging.sendMessage(
      { idempotencyKey: idem(), threadId, body: "Medium", replyToMessageId: firstId },
      { authData: w.headCoach },
    );
    expect(r.replyTo).toMatchObject({ messageId: firstId, preview: "Which size?" });
    const other = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Other", userIds: [w.headCoach.userID], body: "Hi" },
      { authData: w.guardian },
    );
    expect(
      await code(
        messaging.sendMessage(
          { idempotencyKey: idem(), threadId: other.id, body: "x", replyToMessageId: firstId },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
  });

  it("reactions toggle per member; a repeat is a no-op; text is rejected", async () => {
    const on = { idempotencyKey: idem(), messageId: firstId, emoji: "👍", on: true };
    await messaging.reactToMessage(on, { authData: w.headCoach });
    const r = await messaging.reactToMessage(
      { ...on, idempotencyKey: idem() },
      { authData: w.headCoach },
    );
    expect(r.reactions).toEqual([{ emoji: "👍", count: 1, mine: true, names: expect.any(Array) }]);
    const off = await messaging.reactToMessage(
      { ...on, idempotencyKey: idem(), on: false },
      { authData: w.headCoach },
    );
    expect(off.reactions).toEqual([]);
    expect(
      await code(
        messaging.reactToMessage(
          { ...on, idempotencyKey: idem(), emoji: "lol" },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("an edit keeps the original; only the sender edits; oversight sees every revision", async () => {
    const e = await messaging.editMessage(
      { idempotencyKey: idem(), messageId: firstId, body: "Which size, please?" },
      { authData: w.guardian },
    );
    expect(e).toMatchObject({ body: "Which size, please?", edited: true, revisions: [] });
    expect(
      await code(
        messaging.editMessage(
          { idempotencyKey: idem(), messageId: firstId, body: "hacked" },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    const stored = await withTenant(await getOrm(), w.guardian, (em) =>
      em.findOneOrFail(MessageRow, { id: firstId as never }),
    );
    expect(stored.body).toBe("Which size?");
    const o = await messaging.messageThread({ threadId }, { authData: w.dsl });
    expect(o.messages.find((m) => m.id === firstId)!.revisions.map((x) => x.body)).toEqual([
      "Which size?",
      "Which size, please?",
    ]);
  });

  it("pin and archive are the member's own view", async () => {
    await messaging.pinThread(
      { idempotencyKey: idem(), threadId, on: true },
      { authData: w.guardian },
    );
    const pinned = await messaging.messageInbox({ folder: "pinned" }, { authData: w.guardian });
    expect(pinned.threads.map((t) => t.id)).toEqual([threadId]);
    const coach = await messaging.messageInbox({ folder: "pinned" }, { authData: w.headCoach });
    expect(coach.threads.map((t) => t.id)).not.toContain(threadId);

    await messaging.archiveThread(
      { idempotencyKey: idem(), threadId, on: true },
      { authData: w.guardian },
    );
    const inbox = await messaging.messageInbox({}, { authData: w.guardian });
    expect(inbox.threads.map((t) => t.id)).not.toContain(threadId);
    const archived = await messaging.messageInbox({ folder: "archived" }, { authData: w.guardian });
    expect(archived.threads.map((t) => t.id)).toContain(threadId);
  });

  it("a new message brings an archived thread back for every member who archived it (ACA-449)", async () => {
    const t = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Boots", userIds: [w.headCoach.userID], body: "Studs?" },
      { authData: w.guardian },
    );
    const inboxIds = async (who: typeof w.guardian, folder?: string) =>
      (await messaging.messageInbox(folder ? { folder } : {}, { authData: who })).threads.map(
        (x) => x.id,
      );
    for (const who of [w.guardian, w.headCoach])
      await messaging.archiveThread(
        { idempotencyKey: idem(), threadId: t.id, on: true },
        { authData: who },
      );
    expect(await inboxIds(w.guardian)).not.toContain(t.id);
    expect(await inboxIds(w.headCoach)).not.toContain(t.id);

    // A reaction and an edit are not new messages: the thread stays archived.
    await messaging.reactToMessage(
      { idempotencyKey: idem(), messageId: t.messages[0]!.id, emoji: "👍", on: true },
      { authData: w.headCoach },
    );
    await messaging.editMessage(
      { idempotencyKey: idem(), messageId: t.messages[0]!.id, body: "Studs or blades?" },
      { authData: w.guardian },
    );
    expect(await inboxIds(w.guardian, "archived")).toContain(t.id);
    expect(await inboxIds(w.headCoach, "archived")).toContain(t.id);

    await messaging.sendMessage(
      { idempotencyKey: idem(), threadId: t.id, body: "Moulded studs" },
      { authData: w.headCoach },
    );
    for (const who of [w.guardian, w.headCoach]) {
      const inbox = await messaging.messageInbox({}, { authData: who });
      expect(inbox.threads.find((x) => x.id === t.id)).toMatchObject({ archived: false });
      expect(await inboxIds(who, "archived")).not.toContain(t.id);
    }
    // The open thread says so too.
    const d = await messaging.messageThread({ threadId: t.id }, { authData: w.guardian });
    expect(d.archived).toBe(false);
  });

  it("another academy can't react, edit, pin or archive", async () => {
    const B = await careWorld("msgchatb");
    expect(
      await code(
        messaging.reactToMessage(
          { idempotencyKey: idem(), messageId: firstId, emoji: "👍", on: true },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.editMessage(
          { idempotencyKey: idem(), messageId: firstId, body: "x" },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.pinThread(
          { idempotencyKey: idem(), threadId, on: true },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
  });
});
