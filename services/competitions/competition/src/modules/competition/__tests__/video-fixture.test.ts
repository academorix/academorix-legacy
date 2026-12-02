// Academorix file contract:
// Purpose: proves the fixture read video analysis makes when a session's recording is filed as its match video: the fixture of our team on that session (scheduling's linked match event), with our side, sport, start, venue and the squad's ids with shirt numbers only (never a name), for a server-built caller of the same academy; a session with no fixture of ours or another academy's answers not_found.
// Boundary: competition's own tables through its internal endpoints; read models loaded as the other tests do.
// Runtime: encore test (written; run by the suite, not here)
// Governing contract: ACA-2831 (Cameras 2)

import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competition } from "~encore/clients";

import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";

let w: World;
let other: World;
beforeAll(async () => {
  w = await world("cmvf");
  other = await world("cmvfb");
});

describe("videoFixture", () => {
  it("answers the session's fixture of our team for a server-built caller: ids and shirt numbers, never a name", async () => {
    const d = await competition.createCompetition(draftFor(w), { authData: w.owner });
    const all = d.rounds.flatMap((r) => r.fixtures);
    const ours = all.find((f) => f.team);
    const theirs = all.find((f) => !f.team);
    if (!ours || !theirs) throw new Error("test: expected both kinds of fixture");
    // Scheduling links each fixture to the match event it made for it.
    const eventId = newPublicId("event");
    const lonely = newPublicId("event");
    await competition.linkFixtureEvent({ tenantId: w.tenantId, fixtureId: ours.id, eventId });
    const system = authAs({ tenantID: w.tenantId, name: "Video analysis" });
    const v = await competition.videoFixture({ eventId }, { authData: system });
    expect(v.fixtureId).toBe(ours.id);
    expect(v.eventId).toBe(eventId);
    expect(v.teamId).toBe(w.u10.id);
    expect(v.sportKey).toBe("football");
    expect(["home", "away"]).toContain(v.ourSide);
    expect(v.venue).toBe("Sports Park");
    expect(v.roster.map((r) => r.athleteId).sort()).toEqual([...w.u10.athletes].sort());
    expect(v.roster.map((r) => r.jersey)).toEqual([1, 2, 3, 4, 5]);
    expect(JSON.stringify(v)).not.toMatch(/U10Boys|"name"/);
    // A session with no fixture of ours (a training session, another pairing of the league): not_found.
    await competition.linkFixtureEvent({
      tenantId: w.tenantId,
      fixtureId: theirs.id,
      eventId: lonely,
    });
    expect(await code(competition.videoFixture({ eventId: lonely }, { authData: system }))).toBe(
      "not_found",
    );
    expect(
      await code(competition.videoFixture({ eventId: newPublicId("event") }, { authData: system })),
    ).toBe("not_found");
    // Another academy's caller never sees it.
    const elsewhere = authAs({ tenantID: other.tenantId, name: "Video analysis" });
    expect(await code(competition.videoFixture({ eventId }, { authData: elsewhere }))).toBe(
      "not_found",
    );
    expect(await code(competition.videoFixture({ eventId: "nope" }, { authData: system }))).toBe(
      "not_found",
    );
  });
});
