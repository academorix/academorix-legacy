import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { authAs } from "../../../../../../lib/testing";
import { onAccountErased } from "../listeners/member-erasure";
import { getOrm } from "../../../database/orm";

/*
 * Account erased, medical's handler against the REAL safety read model (ACA-2020, item 5). The
 * other erasure test fakes `safety.memberErasureLinks`; this one fakes nothing: the athletes and
 * their guardian links are written through safety's own sync endpoint, medical's handler asks
 * the real `memberErasureLinks`, and what it deletes or keeps is checked in medical's tables. It
 * pins the contract between the two services: an adult athlete is told apart from a guardian, a
 * minor with their own login is a child, and one user who is BOTH an adult athlete and a
 * guardian loses their own card and not the child's.
 */
const u = (id: string) => fromPublicId("user", id);
const a = (id: string) => fromPublicId("athlete", id);
const tenant = newPublicId("tenant");
const t = fromPublicId("tenant", tenant);
const as = { authData: authAs({ tenantID: tenant, name: "Contract test" }) };

const adultOnly = newPublicId("user");
const both = newPublicId("user"); // an adult athlete AND a guardian of a child
const guardianOnly = newPublicId("user");
const teen = newPublicId("user"); // a minor with their own login
const ids = {
  adultOnly: newPublicId("athlete"),
  both: newPublicId("athlete"),
  bothChild: newPublicId("athlete"),
  guardianChild: newPublicId("athlete"),
  teen: newPublicId("athlete"),
};

const q = async <T>(sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => em.execute<T[]>(sql, p));
const hasCard = async (athlete: string) =>
  (
    await q<{ n: number }>(`SELECT count(*)::int AS n FROM cards WHERE athlete_id = ?::uuid`, [
      a(athlete),
    ])
  )[0]!.n;

async function sync(
  athleteId: string,
  firstName: string,
  dateOfBirth: string,
  opts: { login?: string; guardians?: string[] } = {},
) {
  await safety.syncAthlete(
    {
      athleteId,
      scopePath: "root",
      firstName,
      lastName: "Contract",
      dateOfBirth,
      athleteUserId: opts.login ?? null,
      guardians: (opts.guardians ?? []).map((userId) => ({
        userId,
        name: "Guardian",
        isPrimary: true,
      })),
    },
    as,
  );
  await q(
    `INSERT INTO cards (athlete_id, tenant_id, allergies, updated_at, updated_by)
     VALUES (?::uuid, ?::uuid, '[]', now(), ?::uuid)`,
    [a(athleteId), t, u(opts.guardians?.[0] ?? opts.login ?? newPublicId("user"))],
  );
}

beforeAll(async () => {
  await sync(ids.adultOnly, "Adult", "1990-01-01", { login: adultOnly });
  await sync(ids.both, "Both", "1985-03-03", { login: both });
  await sync(ids.bothChild, "Child", "2015-06-06", { guardians: [both] });
  await sync(ids.guardianChild, "Kid", "2014-02-02", { guardians: [guardianOnly] });
  await sync(ids.teen, "Teen", "2012-12-12", { login: teen });
});

describe("medical's erasure against safety's real links", () => {
  it("an adult athlete: their own card goes, nobody else's", async () => {
    await onAccountErased({ version: 1, userId: adultOnly });
    expect(await hasCard(ids.adultOnly)).toBe(0);
    for (const kept of [ids.both, ids.bothChild, ids.guardianChild, ids.teen])
      expect(await hasCard(kept)).toBe(1);
  });

  it("a guardian: the child's card stays", async () => {
    await onAccountErased({ version: 1, userId: guardianOnly });
    expect(await hasCard(ids.guardianChild)).toBe(1);
  });

  it("a minor with their own login is a child: the card stays", async () => {
    await onAccountErased({ version: 1, userId: teen });
    expect(await hasCard(ids.teen)).toBe(1);
  });

  it("one user who is an adult athlete and a guardian: their own card goes, the child's stays", async () => {
    await onAccountErased({ version: 1, userId: both });
    expect(await hasCard(ids.both)).toBe(0);
    expect(await hasCard(ids.bothChild)).toBe(1);
  });
});
