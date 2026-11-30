import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { ERASED_NAME, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../functions/audit-publish.function";

/*
 * Account erased: the member's name copy on thread membership and on the messages they sent
 * becomes "Deleted user" in every academy; the membership and the messages (body, sender id)
 * stay, other members' rows (same threads and other academies) are untouched; a redelivery
 * changes nothing; and the messages guard still refuses every other UPDATE (migration 8).
 */
// The audit each academy's erasure publishes is captured (and still published).
const audits: { action: string; dedupeKey?: string; target: unknown; changes?: unknown[] }[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      audits.push(args[2]);
      await m.recordSystemAudit(...args);
    }),
  };
});
const tA = newPublicId("tenant");
const tB = newPublicId("tenant");
const erased = newPublicId("user");
const other = newPublicId("user");
const threadA = newPublicId("thread");
const threadB = newPublicId("thread");

const q = async <T>(tenant: string, sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => em.execute<T[]>(sql, p));
const names = (tenant: string) =>
  q<{ user_id: string; name: string }>(
    tenant,
    `SELECT user_id::text, name FROM thread_members ORDER BY name`,
  );

async function seed(tenant: string, thread: string) {
  const t = fromPublicId("tenant", tenant);
  const orm = await getOrm();
  await orm.em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [t],
    );
  await q(
    tenant,
    `INSERT INTO threads (id, tenant_id, kind, subject, replies_allowed, involves_minor, created_by, created_at, last_message_at, retain_until)
     VALUES (?::uuid, ?::uuid, 'direct', 'Hello', true, true, ?::uuid, now(), now(), now() + interval '2 years')`,
    [fromPublicId("thread", thread), t, fromPublicId("user", other)],
  );
  for (const [id, name, kind] of [
    [erased, "Mona Nasser", "guardian"],
    [other, "Coach Omar", "staff"],
  ] as const)
    await q(
      tenant,
      `INSERT INTO thread_members (thread_id, user_id, tenant_id, kind, name, added_by, minor)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, 'creator', false)`,
      [fromPublicId("thread", thread), fromPublicId("user", id), t, kind, name],
    );
  await q(
    tenant,
    `INSERT INTO messages (id, tenant_id, thread_id, sender_user_id, sender_kind, sender_name, body, sent_at, retain_until)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'guardian', 'Mona Nasser', 'See you at nine', now(), now() + interval '2 years')`,
    [
      fromPublicId("message", newPublicId("message")),
      t,
      fromPublicId("thread", thread),
      fromPublicId("user", erased),
    ],
  );
  await q(
    tenant,
    `INSERT INTO messages (id, tenant_id, thread_id, sender_user_id, sender_kind, sender_name, body, sent_at, retain_until)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'staff', 'Coach Omar', 'Noted', now(), now() + interval '2 years')`,
    [
      fromPublicId("message", newPublicId("message")),
      t,
      fromPublicId("thread", thread),
      fromPublicId("user", other),
    ],
  );
}

beforeAll(async () => {
  await seed(tA, threadA);
  await seed(tB, threadB);
});

describe("messaging: account erased", () => {
  it("renames the member's membership copy everywhere and touches nothing else", async () => {
    await onAccountErased({ version: 1, userId: erased });
    for (const t of [tA, tB]) {
      const rows = await names(t);
      expect(rows.find((r) => r.user_id === fromPublicId("user", erased))!.name).toBe(ERASED_NAME);
      expect(rows.find((r) => r.user_id === fromPublicId("user", other))!.name).toBe("Coach Omar");
      expect(rows).toHaveLength(2);
      const m = await q<{ body: string; sender_name: string; sender_user_id: string }>(
        t,
        `SELECT body, sender_name, sender_user_id::text FROM messages ORDER BY body`,
      );
      expect(m).toEqual([
        { body: "Noted", sender_name: "Coach Omar", sender_user_id: fromPublicId("user", other) },
        {
          body: "See you at nine",
          sender_name: ERASED_NAME,
          sender_user_id: fromPublicId("user", erased),
        },
      ]);
    }
  });

  it("a redelivery changes nothing", async () => {
    const before = await names(tA);
    expect((await onAccountErased({ version: 1, userId: erased })).rows).toBe(0);
    expect(await names(tA)).toEqual(before);
  });

  it("the guard admits the rename for the named member only, and nothing else", async () => {
    const msg = (sender: string) =>
      q<{ id: string }>(tA, `SELECT id::text FROM messages WHERE sender_user_id = ?::uuid`, [
        fromPublicId("user", sender),
      ]).then((r) => r[0]!.id);
    const run = async (setting: string | null, sql: string, p: unknown[]) =>
      withTenant(await getOrm(), { tenantID: tA }, async (em) => {
        if (setting)
          await em.execute("SELECT set_config('app.erasing_member', ?, true)", [setting]);
        return em.execute(sql, p);
      });
    const mine = await msg(other);
    // no setting, a body, another name, another member's message: all refused
    await expect(
      run(null, `UPDATE messages SET sender_name = 'Deleted user' WHERE id = ?::uuid`, [mine]),
    ).rejects.toThrow(/never edited/);
    await expect(
      run(fromPublicId("user", other), `UPDATE messages SET body = 'x' WHERE id = ?::uuid`, [mine]),
    ).rejects.toThrow(/never edited/);
    await expect(
      run(
        fromPublicId("user", other),
        `UPDATE messages SET sender_name = 'Someone' WHERE id = ?::uuid`,
        [mine],
      ),
    ).rejects.toThrow(/never edited/);
    await expect(
      run(
        fromPublicId("user", erased),
        `UPDATE messages SET sender_name = 'Deleted user' WHERE id = ?::uuid`,
        [mine],
      ),
    ).rejects.toThrow(/never edited/);
    expect(
      (
        await q<{ sender_name: string }>(
          tA,
          `SELECT sender_name FROM messages WHERE id = ?::uuid`,
          [mine],
        )
      )[0]!.sender_name,
    ).toBe("Coach Omar");
  });

  it("one audit event per academy: the user id and a count, never a name", () => {
    const mine = audits.filter((a) => a.action === "messaging_member.erased");
    expect(mine.map((a) => a.dedupeKey).sort()).toEqual(
      [`messaging.erased:${tA}:${erased}`, `messaging.erased:${tB}:${erased}`].sort(),
    );
    for (const a of mine) {
      expect(a.target).toEqual({ type: "user", id: erased, label: null });
      expect(a.changes).toEqual([
        { field: "threadNamesCleared", after: 1, class: "internal" },
        { field: "messageNamesCleared", after: 1, class: "internal" },
      ]);
      expect(JSON.stringify(a)).not.toContain("Mona");
    }
  });
});
