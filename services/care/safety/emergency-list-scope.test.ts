import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { careWorld, type CareWorld } from "./test-world";

/*
 * The console's alert list shows an alert only when it touches at least one session inside the
 * caller's own scope. An alert with no session in reach is simply absent (no count, no hint).
 * Academy-wide holders see every alert. Acting on one still needs every session in scope.
 */

let w: CareWorld;
let u10Only: AuthData;
let u12Only: AuthData;
const ids = { u10: "", u12: "", both: "" };

beforeAll(async () => {
  w = await careWorld("emergencylist");
  // A U12 family, so an alert for U12's session reaches someone.
  await safety.syncAthlete(
    {
      athleteId: w.u12.athletes[0]!,
      scopePath: w.u12.path,
      firstName: "Girl0",
      lastName: "Family0",
      dateOfBirth: `${new Date().getUTCFullYear() - 11}-01-15`,
      guardians: [{ userId: newPublicId("user"), name: "Huda Parent", isPrimary: true }],
      teams: [{ teamId: w.u12.id, teamName: "U12 Girls", teamPath: w.u12.path }],
    },
    { authData: w.owner },
  );
  u10Only = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.u10.path)],
    name: "Sami Scoped",
  });
  u12Only = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.u12.path)],
    name: "Rana Scoped",
  });
  const u10Session = await soonSession(w, 90);
  const u12Session = await soonSession(w, 150, { teamId: w.u12.id });
  const send = async (eventIds: string[]) =>
    (
      await safety.sendEmergencyBroadcast(
        {
          idempotencyKey: idem(),
          kind: "facility",
          title: "Pitch closed",
          message:
            "The pitch is closed for repairs. Everyone waits in the clubhouse until staff say so.",
          eventIds,
          cancelSessions: false,
        },
        { authData: w.owner },
      )
    ).id;
  ids.u10 = await send([u10Session]);
  ids.u12 = await send([u12Session]);
  ids.both = await send([u10Session, u12Session]);
});

const listed = async (as: AuthData) =>
  (await safety.emergencyBroadcasts({ authData: as })).broadcasts.map((b) => b.id);

describe("the alert list shows alerts that touch the caller's own scope", () => {
  it("a team-scoped user sees their team's alert and the academy-wide one, not another team's", async () => {
    const u10 = await listed(u10Only);
    expect(u10).toContain(ids.u10);
    expect(u10).toContain(ids.both);
    expect(u10).not.toContain(ids.u12);

    const u12 = await listed(u12Only);
    expect(u12).toContain(ids.u12);
    expect(u12).toContain(ids.both);
    expect(u12).not.toContain(ids.u10);
  });

  it("the owner sees every alert, newest first", async () => {
    const all = await listed(w.owner);
    expect(all.slice(0, 3)).toEqual([ids.both, ids.u12, ids.u10]);
  });
});
