import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { availabilityOf } from "../actions/site-data";

/*
 * The website's internal reads of tenancy (plan sites-builder §6, review F1 / F6): numbers and
 * enums only for teams and branches the academy chose; the floor of six; archived teams gone; the
 * caller's grants decide what may be chosen; another academy's tenant gets nothing.
 */

/** In every free-text column the reads touch: none may come back. */
const SENTINEL = "ZZSENTINELzz";

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} ${SENTINEL} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: `Branch ${SENTINEL}` },
    { authData: owner },
  );
  const team = async (name: string, capacity: number) => {
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name },
      { authData: owner },
    );
    const teamId = toPublicId("team", fromPublicId("scope", node.id));
    await tenancy.saveTeam(
      {
        teamId,
        name: `${name} ${SENTINEL}`,
        sportKey: "football",
        ageGroup: `U10 ${SENTINEL}`,
        level: "development",
        capacity,
        status: "active",
        seasonId: null,
        ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 10 },
        registrationWindow: {
          id: newPublicId("window"),
          name: `Window ${SENTINEL}`,
          capacity,
          registered: 2,
          closesAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        },
        plan: {
          id: newPublicId("plan"),
          name: `Plan ${SENTINEL}`,
          price: { amountMinor: 65_000, currency: "AED" },
        },
        coaches: [],
      },
      { authData: owner },
    );
    return { teamId, scopeId: node.id, path: node.path };
  };
  const big = await team("Juniors", 12);
  const small = await team("Private trio", 3);
  // A branch profile with free text everywhere and a precise pin.
  await withTenant(await getOrm(), owner, (em) =>
    em.execute(
      `INSERT INTO structure_nodes (tenant_id, scope_id, kind, profile, updated_at)
       VALUES (?::uuid, ?::uuid, 'branch', ?::jsonb, now())
       ON CONFLICT (tenant_id, scope_id) DO UPDATE SET profile = EXCLUDED.profile`,
      [
        fromPublicId("tenant", t.tenantId),
        fromPublicId("scope", branch.id),
        JSON.stringify({
          name: `Home of ${SENTINEL}`,
          address: `Villa 12 ${SENTINEL}`,
          city: `City ${SENTINEL}`,
          sports: ["football", "swimming"],
          facilities: [`Pool ${SENTINEL}`],
          capacity: 40,
          location: { lat: 25.1234567, lng: 55.7654321 },
        }),
      ],
    ),
  );
  return { ...t, owner, branch, big, small };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("sda");
  B = await academy("sdb");
});

describe("tenancy site reads", () => {
  it("teams: exact keys, numbers only, nothing below the floor of six", async () => {
    const { teams } = await tenancy.siteTeams({
      tenantId: A.tenantId,
      refs: [A.big.teamId, A.small.teamId],
    });
    expect(teams.map((t) => t.ref)).toEqual([A.big.teamId]);
    expect(Object.keys(teams[0]!).sort()).toEqual(
      ["availability", "fee", "maxAge", "minAge", "ref"].sort(),
    );
    expect(teams[0]).toMatchObject({
      minAge: 8,
      maxAge: 10,
      availability: "open",
      fee: { amountMinor: 65_000, currency: "AED" },
    });
    expect(JSON.stringify(teams)).not.toContain(SENTINEL);
  });

  it("branches: sports and a pin rounded to 4 places, never a name or address", async () => {
    const { branches } = await tenancy.siteBranches({ tenantId: A.tenantId, refs: [A.branch.id] });
    expect(branches).toEqual([
      {
        ref: A.branch.id,
        sports: ["football", "swimming"],
        location: { lat: 25.1235, lng: 55.7654 },
      },
    ]);
    expect(JSON.stringify(branches)).not.toContain(SENTINEL);
  });

  it("another academy's tenant gets nothing for A's refs", async () => {
    expect((await tenancy.siteTeams({ tenantId: B.tenantId, refs: [A.big.teamId] })).teams).toEqual(
      [],
    );
    expect(
      (await tenancy.siteBranches({ tenantId: B.tenantId, refs: [A.branch.id] })).branches,
    ).toEqual([]);
  });

  it("an archived team disappears", async () => {
    const C = await academy("sdc");
    await withTenant(await getOrm(), C.owner, (em) =>
      em.execute(`UPDATE scopes SET status = 'archived' WHERE id = ?::uuid`, [
        fromPublicId("scope", C.big.scopeId),
      ]),
    );
    expect((await tenancy.siteTeams({ tenantId: C.tenantId, refs: [C.big.teamId] })).teams).toEqual(
      [],
    );
  });

  it("choices: only what the caller may read; another academy's refs never", async () => {
    // An admin whose grant reaches only the small team (a scoped grant, ADR-0032 style).
    const coachOfSmall = authAs({ tenantID: A.tenantId, grants: [grant("admin", A.small.path)] });
    const all = [A.big.teamId, A.small.teamId, A.branch.id, B.big.teamId];
    expect(
      (await tenancy.siteChoicesAllowed({ refs: all }, { authData: A.owner })).allowed.sort(),
    ).toEqual([A.big.teamId, A.small.teamId, A.branch.id].sort());
    const coach = (await tenancy.siteChoicesAllowed({ refs: all }, { authData: coachOfSmall }))
      .allowed;
    expect(coach).toContain(A.small.teamId);
    expect(coach).not.toContain(A.big.teamId);
    expect(coach).not.toContain(B.big.teamId);
  });
});

describe("availabilityOf", () => {
  const now = new Date("2026-11-12T00:00:00Z");
  const w = (capacity: number | null, registered: number, closesAt = "2026-12-01T00:00:00Z") => ({
    capacity,
    registered,
    closesAt,
  });
  it("a word, never a count, and nothing for small or closed groups", () => {
    expect(availabilityOf(null, now)).toBeNull();
    expect(availabilityOf(w(null, 3), now)).toBeNull();
    expect(availabilityOf(w(5, 1), now)).toBeNull();
    expect(availabilityOf(w(6, 1), now)).toBe("open");
    expect(availabilityOf(w(6, 6), now)).toBe("full");
    expect(availabilityOf(w(8, 7), now)).toBe("open"); // "few" only from 10 places
    expect(availabilityOf(w(10, 8), now)).toBe("few");
    expect(availabilityOf(w(12, 1, "2026-11-01T00:00:00Z"), now)).toBeNull();
  });
});
