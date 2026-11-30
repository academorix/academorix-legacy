// Academorix file contract:
// Purpose: proves the fixture read video analysis makes when a session's recording is filed as its match video: our team, side, sport, start, venue and the squad's ids with shirt numbers only (never a name), for a server-built caller of the same academy; a fixture with no team of ours or another academy's answers not_found.
// Boundary: competition's own tables through its internal endpoint; read models loaded as the other tests do.
// Runtime: encore test (written; run by the suite, not here)
// Governing contract: ACA-2831 (Cameras 2)

import { beforeAll, describe, expect, it } from "vitest";
import { competition } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import { code, draftFor, world, type World } from "./test-world";

let w: World;
let other: World;
beforeAll(async () => {
  w = await world("cmvf");
  other = await world("cmvfb");
});

describe("videoFixture", () => {
  it("answers our fixture for a server-built caller: ids and shirt numbers, never a name", async () => {
    const d = await competition.createCompetition(draftFor(w), { authData: w.owner });
    const all = d.rounds.flatMap((r) => r.fixtures);
    const ours = all.find((f) => f.team);
    const theirs = all.find((f) => !f.team);
    if (!ours || !theirs) throw new Error("test: expected both kinds of fixture");
    const system = authAs({ tenantID: w.tenantId, name: "Video analysis" });
    const v = await competition.videoFixture({ fixtureId: ours.id }, { authData: system });
    expect(v.fixtureId).toBe(ours.id);
    expect(v.teamId).toBe(w.u10.id);
    expect(v.sportKey).toBe("football");
    expect(["home", "away"]).toContain(v.ourSide);
    expect(v.venue).toBe("Sports Park");
    expect(v.roster.map((r) => r.athleteId).sort()).toEqual([...w.u10.athletes].sort());
    expect(v.roster.map((r) => r.jersey)).toEqual([1, 2, 3, 4, 5]);
    expect(JSON.stringify(v)).not.toMatch(/U10Boys|"name"/);
    // Another pairing of the league (no team of ours): not_found.
    expect(
      await code(competition.videoFixture({ fixtureId: theirs.id }, { authData: system })),
    ).toBe("not_found");
    // Another academy's caller never sees it.
    const elsewhere = authAs({ tenantID: other.tenantId, name: "Video analysis" });
    expect(
      await code(competition.videoFixture({ fixtureId: ours.id }, { authData: elsewhere })),
    ).toBe("not_found");
    expect(await code(competition.videoFixture({ fixtureId: "nope" }, { authData: system }))).toBe(
      "not_found",
    );
  });
});
