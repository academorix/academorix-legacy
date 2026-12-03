import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { messaging, safety } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { MessageRow, ThreadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { purgeTenant } from "../actions/api.action";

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
    expect(teen).toMatchObject({
      kind: "athlete",
      minor: true,
      noGuardianOnRecord: false,
      blockedReason: null,
    });
    expect(teen.detail).toMatch(/a guardian is copied/);
    expect(c.contacts.some((x) => x.name === "Sara Parent")).toBe(true);
    expect(c.contacts.some((x) => x.detail.startsWith("Girl"))).toBe(false); // not the U12 families
    const preview = await messaging.previewThread(
      { userIds: [w.teen.userID] },
      { authData: w.headCoach },
    );
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Gala entries",
        userIds: [w.teen.userID],
        body: "You're entered for the 200m.",
      },
      { authData: w.headCoach },
    );
    // MB-4: the preview says about each person what the thread will say (role line, copy flag).
    for (const m of t.members) {
      const p = preview.members.find((x) => x.userId === m.userId);
      expect(p).toMatchObject({ kind: m.kind, copied: m.copied, detail: m.detail });
    }
    expect(t.involvesMinor).toBe(true);
    expect(t.members.some((m) => m.copied && m.name === "Teen Parent")).toBe(true);
    expect(t.notice).toMatch(/copied/);
    expect(new Date(t.retainUntil).getUTCFullYear()).toBe(new Date().getUTCFullYear() + 7);
  });

  it("a minor with no guardian on record is marked in contacts and staff can't message them (ACA-3649)", async () => {
    const orphan = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name: "Solo Minor",
    });
    await safety.syncAthlete(
      {
        athleteId: newPublicId("athlete"),
        scopePath: w.u10.path,
        firstName: "Solo",
        lastName: "Minor",
        dateOfBirth: `${new Date().getUTCFullYear() - 15}-01-15`,
        athleteUserId: orphan.userID,
        guardians: [],
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      { authData: w.owner },
    );
    await safety.syncPerson(
      { userId: orphan.userID, name: "Solo Minor", kind: "athlete" },
      { authData: w.owner },
    );
    const c = await messaging.messageContacts({}, { authData: w.headCoach });
    const solo = c.contacts.find((x) => x.userId === orphan.userID)!;
    expect(solo).toMatchObject({ kind: "athlete", minor: true, noGuardianOnRecord: true });
    expect(solo.detail).toMatch(/no guardian on record/);
    expect(solo.blockedReason).toMatch(/no guardian on record/);
    // The rest of the list is unaffected: the guarded teen can still be messaged.
    expect(c.contacts.find((x) => x.userId === w.teen.userID)?.blockedReason).toBeNull();
    const preview = await messaging.previewThread(
      { userIds: [orphan.userID] },
      { authData: w.headCoach },
    );
    expect(preview).toMatchObject({ ok: false, members: [] });
    expect(preview.reason).toBe(solo.blockedReason);
    expect(
      await code(
        messaging.startThread(
          {
            idempotencyKey: idem(),
            subject: "Training",
            userIds: [orphan.userID],
            body: "See you Saturday.",
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    // The minor themself can't open a private channel with staff either.
    const own = await messaging.messageContacts({}, { authData: orphan });
    const coach = own.contacts.find((x) => x.userId === w.headCoach.userID);
    expect(coach?.blockedReason).toMatch(/no guardian on record/);
    expect(
      await code(
        messaging.startThread(
          {
            idempotencyKey: idem(),
            subject: "Question",
            userIds: [w.headCoach.userID],
            body: "Hi coach",
          },
          { authData: orphan },
        ),
      ),
    ).toBe("failed_precondition");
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
    // MB-4c: a family viewer's role lines are "Guardian" or empty, never a child's name; staff see
    // the full role line.
    const asFamily = await messaging.messageThread({ threadId }, { authData: w.guardian });
    for (const m of asFamily.members) expect(["Guardian", ""]).toContain(m.detail);
    const asStaff = await messaging.messageThread({ threadId }, { authData: w.headCoach });
    expect(asStaff.members.some((m) => m.detail.endsWith("'s guardian"))).toBe(true);
    const preview = await messaging.previewThread(
      { userIds: [w.headCoach.userID] },
      { authData: w.guardian },
    );
    for (const m of preview.members) expect(["Guardian", ""]).toContain(m.detail);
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
    expect(reply.receiptSummary).toBe("Sent");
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

describe("per-thread mute", () => {
  it("a member mutes and unmutes; the guardian copy can't mute", async () => {
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Mute check",
        userIds: [w.teen.userID],
        body: "Training moved to 6pm.",
      },
      { authData: w.headCoach },
    );
    expect(t.muted).toBe(false);
    const muted = await messaging.muteThread(
      { idempotencyKey: idem(), threadId: t.id, until: "8h" },
      { authData: w.teen },
    );
    expect(muted.muted).toBe(true);
    const inbox = await messaging.messageInbox({}, { authData: w.teen });
    expect(inbox.threads.find((x) => x.id === t.id)).toMatchObject({ muted: true, canMute: true });

    // A muted member still sees the next message (only push / email / SMS are skipped).
    await messaging.sendMessage(
      { idempotencyKey: idem(), threadId: t.id, body: "Bring water." },
      { authData: w.headCoach },
    );
    const seen = await messaging.messageThread({ threadId: t.id }, { authData: w.teen });
    expect(seen.messages.some((m) => m.body === "Bring water.")).toBe(true);

    const copy = t.members.find((m) => m.copied)!;
    const parent = authAs({
      tenantID: w.tenantId,
      userID: copy.userId,
      grants: [grant("guardian", w.rootPath)],
      name: copy.name,
    });
    expect(
      await code(
        messaging.muteThread(
          { idempotencyKey: idem(), threadId: t.id, until: "forever" },
          { authData: parent },
        ),
      ),
    ).toBe("failed_precondition");

    const off = await messaging.muteThread(
      { idempotencyKey: idem(), threadId: t.id, until: "off" },
      { authData: w.teen },
    );
    expect(off).toEqual({ muted: false, mutedUntil: null });
    expect(
      await code(
        messaging.muteThread(
          { idempotencyKey: idem(), threadId: t.id, until: "2d" },
          { authData: w.teen },
        ),
      ),
    ).toBe("invalid_argument");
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

describe("weekly digest unread counts (spec 057 V.42)", () => {
  it("counts others' messages after the read mark, per member, in one academy only", async () => {
    const count = async (userId: string) =>
      (await messaging.unreadCountsInternal({ tenantId: w.tenantId })).counts.find(
        (c) => c.userId === userId,
      )?.unread ?? 0;
    const t = await messaging.startThread(
      {
        idempotencyKey: idem(),
        subject: "Digest check",
        userIds: [w.headCoach.userID],
        body: "Two questions about Saturday.",
      },
      { authData: w.guardian },
    );
    const coachBefore = await count(w.headCoach.userID);
    expect(coachBefore).toBeGreaterThan(0);
    const guardianBefore = await count(w.guardian.userID);
    await messaging.sendMessage(
      { idempotencyKey: idem(), threadId: t.id, body: "And kit?" },
      { authData: w.guardian },
    );
    expect(await count(w.headCoach.userID)).toBe(coachBefore + 1);
    expect(await count(w.guardian.userID)).toBe(guardianBefore); // their own don't count
    await messaging.markThreadRead({ threadId: t.id }, { authData: w.headCoach });
    expect(await count(w.headCoach.userID)).toBe(coachBefore - 1);
  });
});
