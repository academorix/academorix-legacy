import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { AthleteHandedOverV1 } from "../../../../../people/src/infra/topics";
import { onAthleteHandedOver } from "../functions/handover";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../../../../../../care/medical/src/modules/medical/functions/audit-publish.function";

/*
 * ACA-2775: an athlete turned 18 and took over (`people.athlete-handed-over`). On their threads
 * their member row is no longer a minor's, and the guardian copy the system added for them ends:
 * a former guardian added by the system leaves, unless a sibling on the thread is still a minor;
 * a guardian who was a party in their own right stays; messages are never touched. Another
 * academy's threads are not read or changed. A redelivery changes nothing and audits nothing.
 */

const audits: { action: string; dedupeKey?: string }[] = [];
vi.mock(
  "../../../../../../care/medical/src/modules/medical/functions/audit-publish.function",
  async (orig) => {
    const m = await orig<typeof AuditPublish>();
    return {
      ...m,
      recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
        audits.push(args[2]);
        await m.recordSystemAudit(...args);
      }),
    };
  },
);

const tA = newPublicId("tenant");
const tB = newPublicId("tenant");
const athlete = newPublicId("user");
const sibling = newPublicId("user");
const guardian = newPublicId("user");
const partyGuardian = newPublicId("user");
const coach = newPublicId("user");
const athleteId = newPublicId("athlete");
/** Athlete + coach + the system's guardian copy. */
const solo = newPublicId("thread");
/** Athlete + a sibling who is still a minor + coach + the system's guardian copy. */
const withSibling = newPublicId("thread");
/** Athlete + coach + a guardian who started the thread themself. */
const party = newPublicId("thread");
/** The same people in another academy. */
const elsewhere = newPublicId("thread");

const q = async <T>(tenant: string, sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => em.execute<T[]>(sql, p));

type Member = readonly [user: string, kind: string, addedBy: string, minor: boolean];

async function seed(tenant: string, thread: string, members: readonly Member[]) {
  const t = fromPublicId("tenant", tenant);
  await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [t],
    );
  await q(
    tenant,
    `INSERT INTO threads (id, tenant_id, kind, subject, replies_allowed, involves_minor, created_by, created_at, last_message_at, retain_until)
     VALUES (?::uuid, ?::uuid, 'direct', 'Training', true, true, ?::uuid, now(), now(), now() + interval '7 years')`,
    [fromPublicId("thread", thread), t, fromPublicId("user", coach)],
  );
  for (const [user, kind, addedBy, minor] of members)
    await q(
      tenant,
      `INSERT INTO thread_members (thread_id, user_id, tenant_id, kind, name, added_by, minor)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'Member', ?, ?)`,
      [fromPublicId("thread", thread), fromPublicId("user", user), t, kind, addedBy, minor],
    );
  await q(
    tenant,
    `INSERT INTO messages (id, tenant_id, thread_id, sender_user_id, sender_kind, sender_name, body, sent_at, retain_until)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'staff', 'Coach', 'Nine sharp', now(), now() + interval '7 years')`,
    [
      fromPublicId("message", newPublicId("message")),
      t,
      fromPublicId("thread", thread),
      fromPublicId("user", coach),
    ],
  );
}

const members = (tenant: string, thread: string) =>
  q<{ user_id: string; kind: string; minor: boolean }>(
    tenant,
    `SELECT user_id::text AS user_id, kind, minor FROM thread_members WHERE thread_id = ?::uuid ORDER BY kind, user_id`,
    [fromPublicId("thread", thread)],
  );
const has = (rows: { user_id: string }[], user: string) =>
  rows.some((r) => r.user_id === fromPublicId("user", user));
const minorOf = (rows: { user_id: string; minor: boolean }[], user: string) =>
  rows.find((r) => r.user_id === fromPublicId("user", user))?.minor;

const event: AthleteHandedOverV1 = {
  version: 1,
  dedupeKey: `athlete.handed-over:${athleteId}`,
  tenantId: tA,
  athleteId,
  selfUserId: athlete,
  formerGuardianUserIds: [guardian, partyGuardian],
  occurredAt: "2031-03-25T05:00:00.000Z",
};

beforeAll(async () => {
  await seed(tA, solo, [
    [athlete, "athlete", "creator", true],
    [coach, "staff", "creator", false],
    [guardian, "guardian", "system", false],
  ]);
  await seed(tA, withSibling, [
    [athlete, "athlete", "creator", true],
    [sibling, "athlete", "creator", true],
    [coach, "staff", "creator", false],
    [guardian, "guardian", "system", false],
  ]);
  await seed(tA, party, [
    [athlete, "athlete", "creator", true],
    [coach, "staff", "creator", false],
    [partyGuardian, "guardian", "creator", false],
  ]);
  await seed(tB, elsewhere, [
    [athlete, "athlete", "creator", true],
    [coach, "staff", "creator", false],
    [guardian, "guardian", "system", false],
  ]);
});

describe("messaging: an athlete takes over at 18", () => {
  it("ends the system's guardian copy unless a sibling is still a minor; a party stays", async () => {
    const r = await onAthleteHandedOver(event);
    expect(r).toEqual({ threads: 3, dropped: 1 });

    const s = await members(tA, solo);
    expect(has(s, guardian)).toBe(false);
    expect(minorOf(s, athlete)).toBe(false);
    expect(has(s, coach)).toBe(true);

    const w = await members(tA, withSibling);
    expect(has(w, guardian)).toBe(true);
    expect(minorOf(w, athlete)).toBe(false);
    expect(minorOf(w, sibling)).toBe(true);

    const p = await members(tA, party);
    expect(has(p, partyGuardian)).toBe(true);
    expect(minorOf(p, athlete)).toBe(false);

    // Messages stay (evidence).
    const kept = await q<{ n: string }>(tA, `SELECT count(*)::text AS n FROM messages`);
    expect(kept[0]?.n).toBe("3");
    expect(audits.filter((x) => x.action === "messaging_guardian_copy.ended")).toHaveLength(1);
  });

  it("never reads or changes another academy's threads", async () => {
    const b = await members(tB, elsewhere);
    expect(has(b, guardian)).toBe(true);
    expect(minorOf(b, athlete)).toBe(true);
  });

  it("a redelivery changes nothing and audits nothing", async () => {
    const before = await members(tA, solo);
    expect(await onAthleteHandedOver(event)).toEqual({ threads: 0, dropped: 0 });
    expect(await members(tA, solo)).toEqual(before);
    expect(audits.filter((x) => x.action === "messaging_guardian_copy.ended")).toHaveLength(1);
  });

  it("an athlete with no own login has no threads of their own: nothing to do", async () => {
    expect(await onAthleteHandedOver({ ...event, selfUserId: null })).toEqual({
      threads: 0,
      dropped: 0,
    });
  });
});
