import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { messaging, safety } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, code, type CareWorld } from "../../care/safety/test-world";
import { MessageRow, ThreadRow } from "./entities";
import { getOrm } from "./orm";
import { purgeTenant } from "./api";
import { hub } from "./fanout";
import type { MessagingFrame } from "./hub";

/* Ported from the retired fixture adapter's messaging tests. */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("msg");
});

describe("threads under the safeguarding rules", () => {
  let threadId = "";

  it("a coach messaging a minor copies the guardian automatically", async () => {
    const c = await messaging.messageContacts({}, { authData: w.headCoach });
    const teen = c.contacts.find((x) => x.userId === w.teen.userID)!;
    expect(teen).toMatchObject({ kind: "athlete", minor: true });
    expect(c.contacts.some((x) => x.name === "Sara Parent")).toBe(true);
    expect(c.contacts.some((x) => x.detail.startsWith("Girl"))).toBe(false); // not the U12 families
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Gala entries",
        userIds: [w.teen.userID],
        body: "You're entered for the 200m.",
      },
      { authData: w.headCoach },
    );
    expect(t.involvesMinor).toBe(true);
    expect(t.members.some((m) => m.copied && m.name === "Teen Parent")).toBe(true);
    expect(t.notice).toMatch(/copied/);
    expect(new Date(t.retainUntil).getUTCFullYear()).toBe(new Date().getUTCFullYear() + 7);
  });

  it("families message staff, never each other", async () => {
    const c = await messaging.messageContacts({}, { authData: w.guardian });
    expect(c.contacts.every((x) => x.kind === "staff")).toBe(true);
    expect(c.contacts.some((x) => x.name === "Omar Head")).toBe(true);
    expect(
      await code(
        messaging.startThread(
          {
            idempotencyKey: idem(),
            subject: "Carpool?",
            userIds: [w.otherGuardian.userID],
            body: "Hi!",
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Saturday",
        userIds: [w.headCoach.userID],
        body: "Is Adam playing?",
      },
      { authData: w.guardian },
    );
    threadId = t.id;
    expect(t.athletes.map((x) => x.name)).toEqual(["Adam Haddad"]);
  });

  it("staff message colleagues in a thread about no child; families still see only their staff", async () => {
    const c = await messaging.messageContacts({}, { authData: w.admin });
    const colleague = c.contacts.find((x) => x.userId === w.staffUserIds.assistant)!;
    expect(colleague).toMatchObject({ kind: "staff", athleteIds: [], minor: false });
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Documents needed",
        userIds: [w.staffUserIds.assistant],
        body: "Please send your first-aid certificate.",
      },
      { authData: w.admin },
    );
    expect(t.involvesMinor).toBe(false);
    expect(t.athletes).toEqual([]);
    expect(t.members.map((m) => m.kind).sort()).toEqual(["staff", "staff"]);
    const g = await messaging.messageContacts({}, { authData: w.guardian });
    expect(g.contacts.every((x) => x.athleteIds.length > 0)).toBe(true);
  });

  it("read receipts; staff can't delete; a guardian hides from their own view only", async () => {
    const reply = await messaging.sendMessage(
      { idempotencyKey: idem(), threadId, body: "Yes, in the starting squad." },
      { authData: w.headCoach },
    );
    expect(reply.receiptSummary).toBe("Delivered");
    const g = await messaging.messageThread({ threadId }, { authData: w.guardian });
    const theirs = g.messages.find((m) => m.id === reply.id)!;
    expect(theirs.canHide).toBe(true);
    const c = await messaging.messageThread({ threadId }, { authData: w.headCoach });
    expect(c.messages.find((m) => m.id === reply.id)?.receiptSummary).toBe("Read");
    const guardianMsg = c.messages.find((m) => !m.mine)!;
    expect(guardianMsg.canHide).toBe(false);
    expect(
      await code(
        messaging.hideMessage(
          { idempotencyKey: idem(), messageId: guardianMsg.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    await messaging.hideMessage(
      { idempotencyKey: idem(), messageId: reply.id },
      { authData: w.guardian },
    );
    expect(
      (await messaging.messageThread({ threadId }, { authData: w.guardian })).messages.some(
        (m) => m.id === reply.id,
      ),
    ).toBe(false);
    expect(
      (await messaging.messageThread({ threadId }, { authData: w.headCoach })).messages.some(
        (m) => m.id === reply.id,
      ),
    ).toBe(true);
    // The database refuses to edit or delete a live message.
    await expect(
      withTenant(await getOrm(), w.owner, (em) => em.execute("UPDATE messages SET body = 'x'")),
    ).rejects.toThrow(/never edited/);
  });

  it("broadcasts reach guardians of minors; replies go privately to the sender", async () => {
    const b = await messaging.sendBroadcast(
      {
        idempotencyKey: idem(),
        subject: "Kit collection",
        teamId: w.u10.id,
        body: "New kit is at reception.",
      },
      { authData: w.headCoach },
    );
    const ids = b.members.map((m) => m.userId);
    expect(ids).toContain(w.guardian.userID);
    expect(ids).not.toContain(w.teen.userID); // a minor never receives a broadcast directly
    expect(
      await code(
        messaging.sendMessage(
          { idempotencyKey: idem(), threadId: b.id, body: "Thanks!" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    const r = await messaging.replyPrivately(
      { idempotencyKey: idem(), threadId: b.id, body: "Which sizes?" },
      { authData: w.guardian },
    );
    expect(r.kind).toBe("direct");
    expect(r.replyToThreadId).toBe(b.id);
    expect(r.members.map((m) => m.userId).sort()).toEqual(
      [w.guardian.userID, w.headCoach.userID].sort(),
    );
  });

  it("report → a safety concern for the DSL; oversight is DSL-only and logged", async () => {
    const t = await messaging.messageThread({ threadId }, { authData: w.guardian });
    const coachMsg = (
      await messaging.messageThread({ threadId }, { authData: w.headCoach })
    ).messages.find((m) => m.mine)!;
    void t;
    const rep = await messaging.reportMessage(
      { idempotencyKey: idem(), messageId: coachMsg.id, note: "This made my son uncomfortable." },
      { authData: w.guardian },
    );
    expect(rep.concernRef).toMatch(/^SG-/);
    const cases = await safety.safeguardingCases({ authData: w.dsl });
    expect(cases.queue.some((c) => c.reference === rep.concernRef)).toBe(true);
    const o = await messaging.messageInbox({ scope: "oversight" }, { authData: w.dsl });
    expect(o.threads.length).toBeGreaterThanOrEqual(3);
    const read = await messaging.messageThread({ threadId }, { authData: w.dsl });
    expect(read.oversight).toBe(true);
    expect(read.messages.find((m) => m.id === coachMsg.id)?.reportCount).toBe(1);
    expect(await code(messaging.messageInbox({ scope: "oversight" }, { authData: w.owner }))).toBe(
      "permission_denied",
    );
    expect(await code(messaging.messageThread({ threadId }, { authData: w.owner }))).toBe(
      "not_found",
    );
  });

  it("retention: the purge deletes only what is past retain_until", async () => {
    const t = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(ThreadRow, { id: threadId as never }),
    );
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `INSERT INTO messages (id, tenant_id, thread_id, sender_user_id, sender_kind, sender_name, body, attachments, sent_at, retain_until)
         VALUES (?, ?, ?, ?, 'staff', 'Old', 'old', '[]', now() - interval '8 years', now() - interval '1 year')`,
        [
          fromPublicId("message", newPublicId("message")),
          fromPublicId("tenant", w.tenantId),
          fromPublicId("thread", t.id),
          fromPublicId("user", w.headCoach.userID),
        ],
      ),
    );
    const before = await withTenant(await getOrm(), w.owner, (em) => em.count(MessageRow, {}));
    const r = await purgeTenant(w.tenantId);
    expect(r.messages).toBe(1);
    expect(await withTenant(await getOrm(), w.owner, (em) => em.count(MessageRow, {}))).toBe(
      before - 1,
    );
  });
});

describe("messaging stream", () => {
  it("a post reaches every member's open socket (sender's other devices too), ids only", async () => {
    const heard = (userId: string) => {
      const frames: MessagingFrame[] = [];
      const id = `sock-${userId}`;
      return {
        frames,
        open: () =>
          hub.open({
            id,
            viewer: { tenantID: w.tenantId, userID: userId },
            send: (f) => void frames.push(f),
          }),
        close: () => hub.close(id),
      };
    };
    // The fan-out is a subscription plus a tail pass: wait until a socket has heard `n` frames.
    const until = async (frames: MessagingFrame[], n: number) => {
      for (let i = 0; i < 100 && frames.length < n; i++)
        await new Promise((r) => setTimeout(r, 100));
      expect(frames.length).toBeGreaterThanOrEqual(n);
    };
    const guardian = heard(w.guardian.userID);
    const coach = heard(w.headCoach.userID);
    const bystander = heard(w.otherGuardian.userID);
    await Promise.all([guardian.open(), coach.open(), bystander.open()]);
    try {
      const t = await messaging.startThread(
        {
          idempotencyKey: idem(),
          subject: "Live nudge",
          userIds: [w.headCoach.userID],
          body: "Anyone there?",
        },
        { authData: w.guardian },
      );
      await until(coach.frames, 1);
      await until(guardian.frames, 1);
      expect(coach.frames[0]).toMatchObject({ t: "message", threadId: t.id });
      expect(guardian.frames[0]).toMatchObject({ t: "message", threadId: t.id });
      expect(bystander.frames).toEqual([]);

      await messaging.sendMessage(
        { idempotencyKey: idem(), threadId: t.id, body: "Yes." },
        { authData: w.headCoach },
      );
      await until(guardian.frames, 2);
      await until(coach.frames, 2);

      // Reading elsewhere sends a `read` frame to the thread's members.
      await messaging.markThreadRead({ threadId: t.id }, { authData: w.guardian });
      await until(guardian.frames, 3);
      expect(guardian.frames.at(-1)).toMatchObject({ t: "read", threadId: t.id });
      expect(bystander.frames).toEqual([]);
      expect(JSON.stringify([...guardian.frames, ...coach.frames])).not.toMatch(/Anyone|Yes\./);
    } finally {
      guardian.close();
      coach.close();
      bystander.close();
    }
  });
});

describe("messaging isolation", () => {
  let B: CareWorld;
  let aThread = "";
  beforeAll(async () => {
    B = await careWorld("msgb");
    aThread = (
      await messaging.startThread(
        { idempotencyKey: idem(), subject: "Hello", userIds: [w.guardian.userID], body: "Hi Sara" },
        { authData: w.headCoach },
      )
    ).id;
  });

  it("tenant B gets not_found / nothing for A's threads", async () => {
    expect(await code(messaging.messageThread({ threadId: aThread }, { authData: B.dsl }))).toBe(
      "not_found",
    );
    expect(
      (await messaging.messageInbox({ scope: "oversight" }, { authData: B.dsl })).threads.map(
        (t) => t.id,
      ),
    ).not.toContain(aThread);
    expect(
      await code(
        messaging.sendMessage(
          { idempotencyKey: idem(), threadId: aThread, body: "x" },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed + ORM guard", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["threads", "thread_members", "messages", "message_hidden", "message_reports"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
    await expect((await getOrm()).em.fork().find(MessageRow, {})).rejects.toThrow(
      /filter 'tenant'/,
    );
  });
});
