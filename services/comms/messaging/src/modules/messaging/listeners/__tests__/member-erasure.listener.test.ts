import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { ERASED_NAME, onAccountErased } from "../member-erasure.listener";
import { getOrm } from "../../../../../orm";

/*
 * Account erased: the member's name copy on thread membership becomes "Deleted user" in every
 * academy; the membership stays, other members (same threads and other academies) and the
 * messages are untouched; a redelivery changes nothing.
 */
// The audit each academy's erasure publishes is captured (and still published).
const audits: { action: string; dedupeKey?: string; target: unknown; changes?: unknown[] }[] = [];
vi.mock("../../../../../audit-publish", async (orig) => {
  const m = await orig<typeof import("../../../../../audit-publish")>();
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
      const m = await q<{ body: string; sender_name: string }>(
        t,
        `SELECT body, sender_name FROM messages`,
      );
      expect(m).toEqual([{ body: "See you at nine", sender_name: "Mona Nasser" }]);
    }
  });

  it("a redelivery changes nothing", async () => {
    const before = await names(tA);
    expect((await onAccountErased({ version: 1, userId: erased })).rows).toBe(0);
    expect(await names(tA)).toEqual(before);
  });

  it("one audit event per academy: the user id and a count, never a name", () => {
    const mine = audits.filter((a) => a.action === "messaging_member.erased");
    expect(mine.map((a) => a.dedupeKey).sort()).toEqual(
      [`messaging.erased:${tA}:${erased}`, `messaging.erased:${tB}:${erased}`].sort(),
    );
    for (const a of mine) {
      expect(a.target).toEqual({ type: "user", id: erased, label: null });
      expect(a.changes).toEqual([{ field: "threadNamesCleared", after: 1, class: "internal" }]);
      expect(JSON.stringify(a)).not.toContain("Mona");
    }
  });
});
