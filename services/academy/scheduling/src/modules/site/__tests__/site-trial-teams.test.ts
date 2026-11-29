import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { dayFromNow, oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * The programme each trial runs for, so an academy website can give a trial its programme's
 * sport, branch and ages (sites revamp, content contract §1). Refs only, trial sessions only,
 * and only in the tenant asked for.
 */

const trial = (w: OpsWorld, teamId: string, days: number) =>
  scheduling
    .createSessions(
      {
        idempotencyKey: idem(),
        teamId,
        kind: "trial",
        title: "Trial: Sara H",
        notes: "Villa 12",
        startLocal: `${dayFromNow(days)}T17:00`,
        durationMinutes: 60,
        resourceIds: [w.resources.pitch1],
        coachStaffIds: [teamId === w.u12.id ? w.staff.u12 : w.staff.head],
        recurrence: null,
        skipBreaks: false,
        rsvp: {
          required: false,
          opensDaysBefore: 7,
          closesHoursBefore: 2,
          reminderHoursBefore: 24,
        },
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    )
    .then((r) => r.eventIds[0]!);

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("stta");
  B = await opsWorld("sttb");
});

describe("scheduling siteTrialTeams", () => {
  it("the team of each named trial: two refs, nothing else", async () => {
    const u10 = await trial(A, A.u10.id, 5);
    const u12 = await trial(A, A.u12.id, 6);
    const { trials } = await scheduling.siteTrialTeams({ tenantId: A.tenantId, refs: [u12, u10] });
    expect(trials.sort((a, b) => a.ref.localeCompare(b.ref))).toEqual(
      [
        { ref: u10, teamRef: A.u10.id, coachRef: A.staff.head },
        { ref: u12, teamRef: A.u12.id, coachRef: A.staff.u12 },
      ].sort((a, b) => a.ref.localeCompare(b.ref)),
    );
    expect(JSON.stringify(trials)).not.toMatch(/Sara|Villa/);
  });

  it("a training is not a trial; another tenant, unknown and malformed refs get nothing", async () => {
    const training = await oneOff(A, 4);
    const t = await trial(A, A.u10.id, 7);
    expect(
      (await scheduling.siteTrialTeams({ tenantId: A.tenantId, refs: [training] })).trials,
    ).toEqual([]);
    expect(
      (
        await scheduling.siteTrialTeams({
          tenantId: B.tenantId,
          refs: [t, newPublicId("event"), "evt_bad"],
        })
      ).trials,
    ).toEqual([]);
    expect((await scheduling.siteTrialTeams({ tenantId: A.tenantId, refs: [] })).trials).toEqual(
      [],
    );
  });
});
