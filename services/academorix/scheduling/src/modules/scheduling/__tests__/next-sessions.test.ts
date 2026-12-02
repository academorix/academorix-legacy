import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { EventRow } from "../../../database/entities/entities";
import { NEXT_SESSIONS_MAX_TEAMS } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { opsWorld, soonSession } from "../../../__tests__/test-world";

/*
 * ACA-2678: `nextSessions` answers each team's next scheduled session for the athletes list.
 * Written to run with the scheduling suite (box-green); the pure joins that use its answer are
 * covered by people's list-extras unit test.
 */

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string; message?: string }) => ({ code: e.code, message: e.message }),
  );

describe("nextSessions", () => {
  it("answers the earliest scheduled session of each team, skipping a cancelled one", async () => {
    const w = await opsWorld("nextsessions");
    const cancelled = await soonSession(w, 60);
    const earliest = await soonSession(w, 120);
    await soonSession(w, 240);
    const other = await soonSession(w, 90, { teamId: w.u12.id });
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(EventRow, { id: cancelled as never }, { status: "cancelled" }),
    );
    const r = await scheduling.nextSessions(
      { teamIds: [w.u10.id, w.u12.id, w.u10.id] },
      { authData: w.owner },
    );
    const byTeam = new Map(r.sessions.map((s) => [s.teamId, s]));
    expect(r.sessions).toHaveLength(2);
    expect(byTeam.get(w.u10.id)?.eventId).toBe(earliest);
    expect(byTeam.get(w.u12.id)?.eventId).toBe(other);
    expect(byTeam.get(w.u10.id)?.kind).toBe("training");
  });

  it("leaves out a team with nothing upcoming, another academy's teams, and an empty ask", async () => {
    const w = await opsWorld("nextsessionsnone");
    await soonSession(w, 60);
    const foreign = await opsWorld("nextsessionsforeign");
    const r = await scheduling.nextSessions(
      { teamIds: [w.u12.id, w.u10.id] },
      { authData: w.owner },
    );
    expect(r.sessions.map((s) => s.teamId)).toEqual([w.u10.id]);
    expect(
      (await scheduling.nextSessions({ teamIds: [w.u10.id] }, { authData: foreign.owner }))
        .sessions,
    ).toEqual([]);
    expect(
      (await scheduling.nextSessions({ teamIds: [] }, { authData: w.owner })).sessions,
    ).toEqual([]);
  });

  it(`refuses more than ${NEXT_SESSIONS_MAX_TEAMS} teams, never a short answer`, async () => {
    const w = await opsWorld("nextsessionsmax");
    const teamIds = Array.from({ length: NEXT_SESSIONS_MAX_TEAMS + 1 }, () => newPublicId("team"));
    expect((await failure(scheduling.nextSessions({ teamIds }, { authData: w.owner })))?.code).toBe(
      "invalid_argument",
    );
  });
});
