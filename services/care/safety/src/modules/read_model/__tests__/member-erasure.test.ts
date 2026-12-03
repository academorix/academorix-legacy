import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { upsertAthlete } from "../actions/internal.action";
import {
  ERASED_NAME,
  memberErasureLinks,
  onAccountErased,
  REVOKE_REASON,
} from "../actions/member-erasure.action";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../../safety/functions/audit-publish.function";

/*
 * Account erased: the member's directory name, the athlete login mirror and the pickup rows that
 * are the erased guardian themself are cleared in every academy. Pickup people a guardian entered
 * about OTHER people, other members and the cases stay; a redelivery changes nothing. Since
 * ACA-2769 (1df3965c7b) the people the erased guardian added stay but are suspended, and their
 * live codes are cancelled (ACA-4033 brought this file up to date).
 */
// The audit each academy's erasure publishes is captured (and still published).
const audits: {
  action: string;
  dedupeKey?: string;
  reason?: string | null;
  target: unknown;
  changes?: unknown[];
}[] = [];
vi.mock("../../safety/functions/audit-publish.function", async (orig) => {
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
const u = (id: string) => fromPublicId("user", id);
const q = async <T>(tenant: string, sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => em.execute<T[]>(sql, p));

async function seed(tenant: string) {
  const t = fromPublicId("tenant", tenant);
  const orm = await getOrm();
  await orm.em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [t],
    );
  for (const [id, name] of [
    [erased, "Mona Nasser"],
    [other, "Huda Nasser"],
  ] as const)
    await q(
      tenant,
      `INSERT INTO directory (tenant_id, user_id, name, kind, updated_at) VALUES (?::uuid, ?::uuid, ?, 'guardian', now())`,
      [t, u(id), name],
    );
  const athlete = fromPublicId("athlete", newPublicId("athlete"));
  await q(
    tenant,
    `INSERT INTO athletes (id, tenant_id, scope_path, first_name, last_name, date_of_birth, status, athlete_user_id, updated_at)
     VALUES (?::uuid, ?::uuid, 'root', 'Lina', 'Selfa', '2011-01-01', 'active', ?::uuid, now())`,
    [athlete, t, u(erased)],
  );
  const pickup = (name: string, rel: string, phone: string, guardian: string | null) =>
    q(
      tenant,
      `INSERT INTO pickup_authorisations (id, tenant_id, athlete_id, name, relationship, phone, is_guardian, guardian_user_id, valid_from, added_by, added_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, '2026-01-01', ?::uuid, now())`,
      [
        fromPublicId("pickupAuthorisation", newPublicId("pickupAuthorisation")),
        t,
        athlete,
        name,
        rel,
        phone,
        guardian !== null,
        guardian,
        u(erased),
      ],
    );
  await pickup("Mona Nasser", "mother", "+971 50 111 2222", u(erased));
  await pickup("Uncle Faisal", "uncle", "+971 50 777 8888", null); // entered BY the erased guardian
  await pickup("Huda Nasser", "mother", "+971 50 333 4444", u(other));
}

const state = (tenant: string) =>
  q<Record<string, unknown>>(
    tenant,
    `SELECT 'dir' AS k, user_id::text AS a, name AS b, NULL AS c, NULL AS d FROM directory
     UNION ALL SELECT 'ath', id::text, athlete_user_id::text, first_name, NULL FROM athletes
     UNION ALL SELECT 'pick', name, phone, guardian_user_id::text, revoked_at::text FROM pickup_authorisations
     ORDER BY 1, 2, 3`,
  );

beforeAll(async () => {
  await seed(tA);
  await seed(tB);
});

describe("safety: account erased", () => {
  it("clears the member's own copies in every academy and nothing else", async () => {
    await onAccountErased({ version: 1, userId: erased });
    for (const t of [tA, tB]) {
      const s = await state(t);
      expect(s.find((r) => r.k === "dir" && r.a === u(erased))!.b).toBe(ERASED_NAME);
      expect(s.find((r) => r.k === "dir" && r.a === u(other))!.b).toBe("Huda Nasser");
      expect(s.find((r) => r.k === "ath")).toMatchObject({ b: null, c: "Lina" });
      const pick = s.filter((r) => r.k === "pick");
      const own = pick.find((r) => r.c === u(erased))!;
      expect(own).toMatchObject({ a: ERASED_NAME, b: null });
      // The erased guardian's own authorisation is revoked (owner decision 21 Nov 2026).
      expect(own.d).not.toBeNull();
      // About other people: stays, and is not revoked.
      expect(pick.find((r) => r.a === "Uncle Faisal")).toMatchObject({
        b: "+971 50 777 8888",
        d: null,
      });
      expect(pick.find((r) => r.c === u(other))).toMatchObject({
        a: "Huda Nasser",
        b: "+971 50 333 4444",
        d: null,
      });
    }
  });

  it("a redelivery changes nothing", async () => {
    const before = await state(tA);
    expect((await onAccountErased({ version: 1, userId: erased })).rows).toBe(0);
    expect(await state(tA)).toEqual(before);
  });

  it("remembers whose login the athlete had, and tells medical who is linked how", async () => {
    // After the unlink the login mirror is empty, but the erased user's id is kept beside it.
    const [a] = await q<{ login: string | null; erased: string | null; id: string }>(
      tA,
      `SELECT athlete_user_id::text AS login, erased_login_user_id::text AS erased, id::text AS id FROM athletes`,
    );
    expect(a).toMatchObject({ login: null, erased: u(erased) });
    // `other` is a guardian of that athlete (no own login).
    await q(
      tA,
      `INSERT INTO athlete_guardians (athlete_id, user_id, tenant_id, is_primary, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, true, now())`,
      [a!.id, u(other), fromPublicId("tenant", tA)],
    );
    const athleteId = (await q<{ id: string }>(tA, `SELECT id::text AS id FROM athletes`))[0]!.id;
    const mine = (await memberErasureLinks({ userId: erased })).tenants.find(
      (x) => x.tenantId === tA,
    )!;
    expect(mine.selfAthletes).toEqual([
      { athleteId: toPublicId("athlete", athleteId), age: expect.any(Number) },
    ]);
    expect(mine.selfAthletes[0]!.age).toBeLessThan(18);
    expect(mine.guardedAthleteIds).toEqual([]);
    const theirs = (await memberErasureLinks({ userId: other })).tenants.find(
      (x) => x.tenantId === tA,
    )!;
    expect(theirs.selfAthletes).toEqual([]);
    expect(theirs.guardedAthleteIds).toEqual([toPublicId("athlete", athleteId)]);
    // A user with no link anywhere appears in no academy; a malformed id is refused.
    expect((await memberErasureLinks({ userId: newPublicId("user") })).tenants).toEqual([]);
    await expect(memberErasureLinks({ userId: "nope" })).rejects.toThrow();
  });
});

describe("safety: account erased, the member's own pickup photo", () => {
  const tC = newPublicId("tenant");
  const erasedP = newPublicId("user");
  const photo = newPublicId("file");
  const rowId = newPublicId("pickupAuthorisation");
  const otherRowId = newPublicId("pickupAuthorisation");
  const otherPhoto = newPublicId("file");
  const row = (id: string) =>
    q<{
      name: string;
      photo_ref: string | null;
      revoked_at: string | null;
      suspended_at: string | null;
    }>(
      tC,
      `SELECT name, photo_ref, revoked_at::text AS revoked_at, suspended_at::text AS suspended_at
         FROM pickup_authorisations WHERE id = ?::uuid`,
      [fromPublicId("pickupAuthorisation", id)],
    ).then((r) => r[0]!);

  beforeAll(async () => {
    const orm = await getOrm();
    await orm.em
      .fork()
      .getConnection()
      .execute(
        `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
        [fromPublicId("tenant", tC)],
      );
    const athlete = fromPublicId("athlete", newPublicId("athlete"));
    for (const [id, name, ref, guardian] of [
      [rowId, "Pia Nasser", photo, erasedP],
      // Entered by the erased guardian: stays (kept, not revoked), suspended since ACA-2769.
      [otherRowId, "Uncle Faisal", otherPhoto, null],
    ] as const)
      await q(
        tC,
        `INSERT INTO pickup_authorisations (id, tenant_id, athlete_id, name, relationship, phone, photo_ref, is_guardian, guardian_user_id, valid_from, added_by, added_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'mother', '+971 50 000 1111', ?, ?, ?::uuid, '2026-01-01', ?::uuid, now())`,
        [
          fromPublicId("pickupAuthorisation", id),
          fromPublicId("tenant", tC),
          athlete,
          name,
          ref,
          guardian !== null,
          guardian ? u(guardian) : null,
          u(erasedP),
        ],
      );
  });

  it("a failing file removal throws and changes nothing; the re-run removes the photo", async () => {
    const spy = vi
      .spyOn(files, "removeOwnedFiles")
      .mockRejectedValueOnce(new Error("files unavailable"));
    await expect(onAccountErased({ version: 1, userId: erasedP })).rejects.toThrow(
      "files unavailable",
    );
    expect(await row(rowId)).toMatchObject({
      name: "Pia Nasser",
      photo_ref: photo,
      revoked_at: null, // rolled back with the rest: not revoked either
    });
    // The person they added is not suspended either: the whole academy's change rolled back.
    expect((await row(otherRowId)).suspended_at).toBeNull();

    spy.mockRestore();
    const removed = vi.spyOn(files, "removeOwnedFiles");
    const r = await onAccountErased({ version: 1, userId: erasedP });
    // ACA-4033: two rows since 1df3965c7b (ACA-2769): the erased guardian's own row is cleared and
    // revoked, and the person they added is suspended.
    expect(r.rows).toBe(2);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed.mock.calls[0]![0]).toEqual({
      ownerId: rowId,
      purpose: "pickup_photo",
      fileIds: [photo],
    });
    removed.mockRestore();
    // The erased person's row: name and photo reference gone, and revoked.
    const mine = await row(rowId);
    expect(mine).toMatchObject({ name: ERASED_NAME, photo_ref: null });
    expect(mine.revoked_at).not.toBeNull();
    // A pickup person the guardian entered keeps their photo and is not revoked, but is suspended
    // (ACA-2769): off the desk list until a remaining guardian confirms them again.
    const added = await row(otherRowId);
    expect(added).toMatchObject({
      name: "Uncle Faisal",
      photo_ref: otherPhoto,
      revoked_at: null,
    });
    expect(added.suspended_at).not.toBeNull();
  });

  it("a redelivery removes nothing more", async () => {
    const removed = vi.spyOn(files, "removeOwnedFiles");
    expect((await onAccountErased({ version: 1, userId: erasedP })).rows).toBe(0);
    expect(removed).not.toHaveBeenCalled();
    removed.mockRestore();
  });

  it("publishes one audit event with counts only", () => {
    const mine = audits.filter((a) => a.action === "safety_member.erased");
    expect(mine.map((a) => a.dedupeKey)).toContain(`safety.erased:${tC}:${erasedP}`);
    const a = mine.find((x) => x.dedupeKey === `safety.erased:${tC}:${erasedP}`)!;
    expect(a.target).toEqual({ type: "user", id: erasedP, label: null });
    expect(a.changes).toEqual([
      { field: "directoryNamesCleared", after: 0, class: "internal" },
      { field: "athleteLoginsUnlinked", after: 0, class: "internal" },
      { field: "pickupRowsCleared", after: 1, class: "internal" },
      { field: "pickupPhotosRemoved", after: 1, class: "internal" },
      { field: "pickupRowsRevoked", after: 1, class: "internal" },
      // ACA-2769 (1df3965c7b): no live code to cancel here; the one person they added is suspended.
      { field: "pickupCodesCancelled", after: 0, class: "internal" },
      { field: "pickupPeopleSuspended", after: 1, class: "internal" },
    ]);
    expect(a.reason).toBe(REVOKE_REASON);
    expect(JSON.stringify(a)).not.toMatch(/Pia|Nasser|\+971/);
  });

  it("a redelivery keeps the first revocation and suspension times", async () => {
    const before = (await row(rowId)).revoked_at;
    const suspendedBefore = (await row(otherRowId)).suspended_at;
    await onAccountErased({ version: 1, userId: erasedP });
    expect((await row(rowId)).revoked_at).toBe(before);
    expect((await row(otherRowId)).suspended_at).toBe(suspendedBefore);
  });
});

describe("safety: a guardian link synced after the erasure", () => {
  const tD = newPublicId("tenant");
  const erasedU = newPublicId("user");
  const athleteId = newPublicId("athlete");
  const revokedAt = (who: string) =>
    q<{ revoked_at: string | null }>(
      tD,
      `SELECT revoked_at::text AS revoked_at FROM pickup_authorisations WHERE guardian_user_id = ?::uuid`,
      [u(who)],
    ).then((r) => r.map((x) => x.revoked_at));

  it("leaves the erased member's row revoked, and creates it revoked on a new link", async () => {
    const orm = await getOrm();
    await orm.em
      .fork()
      .getConnection()
      .execute(
        `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
        [fromPublicId("tenant", tD)],
      );
    const req = {
      athleteId,
      scopePath: "root",
      firstName: "Lina",
      lastName: "Selfa",
      dateOfBirth: "2011-01-01",
      guardians: [{ userId: erasedU, name: "Mona Nasser", isPrimary: true }],
    };
    await withTenant(orm, { tenantID: tD }, async (em) => {
      await upsertAthlete(em, tD, req);
      await em.flush();
    });
    expect(await revokedAt(erasedU)).toEqual([null]);
    await onAccountErased({ version: 1, userId: erasedU });
    const [first] = await revokedAt(erasedU);
    expect(first).not.toBeNull();
    // people's guardian sync arrives again for the kept link, now with identity's anonymised name.
    const again = { ...req, guardians: [{ userId: erasedU, name: ERASED_NAME, isPrimary: true }] };
    await withTenant(orm, { tenantID: tD }, async (em) => {
      await upsertAthlete(em, tD, again);
      await em.flush();
    });
    expect(await revokedAt(erasedU)).toEqual([first]);
    // A second child linked to the erased member later: the new row is born revoked.
    await withTenant(orm, { tenantID: tD }, async (em) => {
      await upsertAthlete(em, tD, { ...again, athleteId: newPublicId("athlete") });
      await em.flush();
    });
    const all = await revokedAt(erasedU);
    expect(all).toHaveLength(2);
    expect(all.every((x) => x !== null)).toBe(true);
  });
});
