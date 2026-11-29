import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Team CSV import (teams-import.ts, row 12.28): dry run creates nothing, a commit creates the
 * valid rows once (same key = same answer), a retry with a new key skips what already exists,
 * and a coach without teams.create is refused.
 */

let owner: AuthData;
let coach: AuthData;

const CSV =
  "name,branch,sport,age_group,level,capacity\nU9 Owls,,football,U9,,16\nBad,,curling,U9,,";

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "imp group",
    slug: testSlug("timp"),
    name: "imp academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "Olivia" });
  coach = authAs({ tenantID: t.tenantId, grants: [grant("head_coach", t.rootPath)], name: "Cora" });
  const s = await tenancy.adminStructure({ authData: owner });
  await tenancy.upsertBranch(
    {
      idempotencyKey: idem(),
      organizationScopeId: s.organizations[0]!.organization.scopeId,
      regionId: s.regions[0]!.id,
      name: "Marina",
      address: "Marina Walk",
      city: "Dubai",
      sports: ["football"],
      capacity: 100,
      facilities: [],
    },
    { authData: owner },
  );
});

describe("importTeams", () => {
  it("dry run reports rows and creates nothing", async () => {
    const r = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: CSV, dryRun: true },
      { authData: owner },
    );
    expect([r.valid, r.invalid, r.created.length]).toEqual([1, 1, 0]);
    expect(r.rows[1]!.errors[0]!.field).toBe("sport");
    const teams = await tenancy.adminTeams({ authData: owner });
    expect(teams.teams.some((x) => x.team.name === "U9 Owls")).toBe(false);
  });

  it("commits the valid rows once and a retry skips them", async () => {
    const key = idem();
    const first = await tenancy.importTeams(
      { idempotencyKey: key, csv: CSV, dryRun: false },
      { authData: owner },
    );
    expect(first.created).toHaveLength(1);
    const replay = await tenancy.importTeams(
      { idempotencyKey: key, csv: CSV, dryRun: false },
      { authData: owner },
    );
    expect(replay.created).toEqual(first.created);
    const again = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: CSV, dryRun: true },
      { authData: owner },
    );
    expect(again.valid).toBe(0);
  });

  it("refuses a caller who can't create teams", async () => {
    await expect(
      tenancy.importTeams({ idempotencyKey: idem(), csv: CSV, dryRun: true }, { authData: coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("reads a season column by name (J7) and setTeamsSeason moves teams in bulk", async () => {
    const season = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      { authData: owner },
    );
    // A second upcoming season makes the default ambiguous, so a row that names no season stays
    // without one (with a single current season it would join that season, PR 871).
    await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2027/28",
        startsOn: "2027-09-01",
        endsOn: "2028-06-30",
        ageCutoff: "2027-12-31",
      },
      { authData: owner },
    );
    const withSeason =
      "name,branch,sport,age_group,season\nU11 Hawks,,football,U11,2026/27\nU12 Kites,,football,U12,2031/32\nU13 Eagles,,football,U13,";
    const dry = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: withSeason, dryRun: true },
      { authData: owner },
    );
    expect(dry.rows.map((r) => r.errors.map((e) => e.field))).toEqual([[], ["season"], []]);
    const done = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: withSeason, dryRun: false },
      { authData: owner },
    );
    expect(done.created).toHaveLength(2);
    const bySeason = async () =>
      new Map(
        (await tenancy.adminTeams({ authData: owner })).teams.map((x) => [
          x.team.name,
          x.team.seasonId,
        ]),
      );
    expect((await bySeason()).get("U11 Hawks")).toBe(season.id);
    expect((await bySeason()).get("U13 Eagles")).toBe("");

    const key = idem();
    const eagles = done.created[1]!;
    const moved = await tenancy.setTeamsSeason(
      { idempotencyKey: key, teamIds: done.created, seasonId: season.id },
      { authData: owner },
    );
    expect(moved).toEqual({ updated: [eagles], unchanged: [done.created[0]!] });
    expect(
      await tenancy.setTeamsSeason(
        { idempotencyKey: key, teamIds: done.created, seasonId: season.id },
        { authData: owner },
      ),
    ).toEqual(moved);
    expect((await bySeason()).get("U13 Eagles")).toBe(season.id);
    await expect(
      tenancy.setTeamsSeason(
        { idempotencyKey: idem(), teamIds: done.created, seasonId: null },
        { authData: coach },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      tenancy.setTeamsSeason(
        { idempotencyKey: idem(), teamIds: [], seasonId: null },
        { authData: owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
