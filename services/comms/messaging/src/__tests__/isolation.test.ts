import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { careWorld, code, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import { MessageRow, ThreadRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation (service checklist): tenant B gets not_found / nothing for tenant A's
 * threads and messages on list / get / write, and RLS is fail-closed.
 */

let A: CareWorld;
let B: CareWorld;
let threadA = "";
let messageA = "";

beforeAll(async () => {
  A = await careWorld("msgisoa");
  B = await careWorld("msgisob");
  const t = await messaging.startThread(
    { idempotencyKey: idem(), subject: "A only", userIds: [A.guardian.userID], body: "Hello" },
    { authData: A.headCoach },
  );
  threadA = t.id;
  messageA = t.messages[0]!.id;
});

describe("messaging isolation", () => {
  it("list: B's inbox (even DSL oversight) holds none of A's threads", async () => {
    for (const authData of [B.dsl, B.headCoach, B.guardian]) {
      const inbox = await messaging.messageInbox(authData === B.dsl ? { scope: "oversight" } : {}, {
        authData,
      });
      expect(inbox.threads.map((x) => x.id)).not.toContain(threadA);
    }
  });

  it("get / write: B on A's thread or message is not_found", async () => {
    expect(await code(messaging.messageThread({ threadId: threadA }, { authData: B.dsl }))).toBe(
      "not_found",
    );
    expect(
      await code(
        messaging.sendMessage(
          { idempotencyKey: idem(), threadId: threadA, body: "x" },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.hideMessage(
          { idempotencyKey: idem(), messageId: messageA },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.reportMessage(
          { idempotencyKey: idem(), messageId: messageA, note: "x" },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
  });

  it("groups, team conversations and delivery marks (2.70): B reaches nothing of A", async () => {
    expect(
      await code(messaging.markDelivered({ threadId: threadA }, { authData: B.guardian })),
    ).toBe("not_found");
    // B's own delivery acknowledgement never moves anything in A.
    expect(await messaging.markDelivered({}, { authData: B.guardian })).toEqual({ threads: 0 });
    expect(
      await code(
        messaging.startGroup(
          { idempotencyKey: idem(), subject: "Cross team", teamId: A.u10.id, body: "x" },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.startGroup(
          {
            idempotencyKey: idem(),
            subject: "Cross group",
            userIds: [A.guardian.userID, A.otherGuardian.userID],
            body: "x",
          },
          { authData: B.headCoach },
        ),
      ),
    ).toBe("not_found");
    const inbox = await messaging.messageInbox({}, { authData: A.guardian });
    expect(inbox.threads.map((t) => t.subject)).not.toContain("Cross group");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "threads",
      "thread_members",
      "messages",
      "message_hidden",
      "message_reports",
      "message_links",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const em = (await getOrm()).em.fork();
    await expect(em.find(MessageRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(ThreadRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("message_reads: A's read receipts are invisible to B and fail closed without a tenant", async () => {
    // The guardian opens A's thread: a receipt is written for the staff message.
    await messaging.messageThread({ threadId: threadA }, { authData: A.guardian });
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const a = await messaging.engagementForReports({ tenantId: A.tenantId, since });
    expect(a.reads.length).toBeGreaterThan(0);
    const b = await messaging.engagementForReports({ tenantId: B.tenantId, since });
    expect(b.reads).toEqual([]);
    expect(b.episodes).toEqual([]);

    // B marking A's thread read is not_found and leaves no receipt behind.
    expect(
      await code(messaging.markThreadRead({ threadId: threadA }, { authData: B.guardian })),
    ).toBe("not_found");

    const orm = await getOrm();
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM message_reads`);
    expect((await withTenant(orm, B.guardian, count))[0]!.n).toBe("0");
    expect((await count(orm.em.fork()))[0]!.n).toBe("0");
    expect(Number((await withTenant(orm, A.guardian, count))[0]!.n)).toBeGreaterThan(0);
  });

  it("stream: B's connection on T2 hears nothing when A publishes to T1", async () => {
    const { setup } = await import("./realtime-testing");
    const { hub, inbox, connect } = setup();
    await connect("b", { tenantID: B.tenantId, userID: B.guardian.userID });
    await hub.publish(A.tenantId, {
      kind: "message",
      threadId: threadA,
      messageId: messageA,
      recipientUserIds: [A.guardian.userID],
      at: new Date().toISOString(),
    });
    expect(inbox.get("b")).toHaveLength(0);
  });

  it("presence: B's thread access on A's thread is not_found", async () => {
    const r = await messaging.threadAccess({ threadId: threadA }, { authData: B.headCoach });
    expect(r.readable).toBe(false);
  });

  it("search: B gets zero hits for A's messages", async () => {
    const r = await messaging.searchMessages({ q: "Hello" }, { authData: B.headCoach });
    expect(r.items.map((i) => i.threadId)).not.toContain(threadA);
  });
});
