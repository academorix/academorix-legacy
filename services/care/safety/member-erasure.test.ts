import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { ERASED_NAME, onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";

/*
 * Account erased: the member's directory name, the athlete login mirror and the pickup rows that
 * are the erased guardian themself are cleared in every academy. Pickup people a guardian entered
 * about OTHER people, other members and the cases stay; a redelivery changes nothing.
 */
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
    `SELECT 'dir' AS k, user_id::text AS a, name AS b, NULL AS c FROM directory
     UNION ALL SELECT 'ath', id::text, athlete_user_id::text, first_name FROM athletes
     UNION ALL SELECT 'pick', name, phone, guardian_user_id::text FROM pickup_authorisations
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
      expect(pick.find((r) => r.c === u(erased))).toMatchObject({ a: ERASED_NAME, b: null });
      // About other people: stays.
      expect(pick.find((r) => r.a === "Uncle Faisal")).toMatchObject({ b: "+971 50 777 8888" });
      expect(pick.find((r) => r.c === u(other))).toMatchObject({
        a: "Huda Nasser",
        b: "+971 50 333 4444",
      });
    }
  });

  it("a redelivery changes nothing", async () => {
    const before = await state(tA);
    expect((await onAccountErased({ version: 1, userId: erased })).rows).toBe(0);
    expect(await state(tA)).toEqual(before);
  });
});
