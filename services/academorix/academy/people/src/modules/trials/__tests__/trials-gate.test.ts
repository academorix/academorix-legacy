import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate } from "../../people/functions/gate.function";
import { buildTestWorld, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * The trials module gate (ACA-2583): with `trials` off for an academy, every exposed trials
 * endpoint (the board, slots, invitations, attendance, decisions, conversion and the trialist's
 * video consent) refuses with `module_off` before it reads or writes anything, for every role.
 * The rest of people keeps answering. With the module on, nothing is refused by the gate.
 * Trial-day video (video-analysis) has its own test: vision/video-analysis/src/modules/video_analysis/__tests__/trial-day-gate.test.ts.
 */

const OFF = "module_off";
const FILES = [
  join(__dirname, "../actions/trials.action.ts"),
  join(__dirname, "../actions/trial-video.action.ts"),
];
const TRIAL_DAY = join(
  __dirname,
  "../../../../../../coaching/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
);
const as = (authData: AuthData) => ({ authData });

/** Switches `trials` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "trials", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Every trials endpoint, with a well-typed request (the gate answers first). */
function calls(w: TestWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const slotId = newPublicId("trialSlot");
  const candidateId = newPublicId("trialCandidate");
  return {
    trialBoard: (a) => people.trialBoard(as(a)),
    createTrialSlot: (a) =>
      people.createTrialSlot(
        {
          idempotencyKey: k(),
          teamId: w.teams.u10.id,
          startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          durationMinutes: 60,
          capacity: 8,
        },
        as(a),
      ),
    inviteTrialCandidate: (a) =>
      people.inviteTrialCandidate(
        {
          idempotencyKey: k(),
          slotId,
          child: { firstName: "Gate", lastName: "Child", dateOfBirth: "2016-04-01", gender: "m" },
          guardian: {
            firstName: "Gate",
            lastName: "Parent",
            email: "gate.parent@example.com",
            phone: null,
          },
        },
        as(a),
      ),
    recordTrialAttendance: (a) =>
      people.recordTrialAttendance({ idempotencyKey: k(), candidateId, attended: true }, as(a)),
    decideTrialCandidate: (a) =>
      people.decideTrialCandidate({ idempotencyKey: k(), candidateId, decision: "offer" }, as(a)),
    convertTrialCandidate: (a) =>
      people.convertTrialCandidate({ idempotencyKey: k(), candidateId }, as(a)),
    recordTrialVideoConsent: (a) =>
      people.recordTrialVideoConsent(
        { idempotencyKey: k(), candidateId, granted: true, givenBy: "Gate Parent" },
        as(a),
      ),
  };
}

describe("trials gate: the module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("trgate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("every exposed trials endpoint is in this test (a new one must be added)", () => {
    expect(exposedEndpoints(FILES)).toEqual(Object.keys(calls(w)).sort());
    // every exposed endpoint of the module's paths (a new file under trials/ included, and the
    // trial-day video endpoints), minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("trials"), "trials")).toEqual(moduleEndpoints("trials"));
    expect(moduleEndpoints("trials")).toEqual(
      [...Object.keys(calls(w)), ...exposedEndpoints([TRIAL_DAY])].sort(),
    );
  });

  it("refuses every one with module_off, for every role", async () => {
    for (const who of [w.owner, w.admin, w.frontDesk, w.coach]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the reason", async () => {
    await expect(people.trialBoard(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/trials module isn't switched on/),
    });
  });

  it("the rest of people still answers", async () => {
    expect(await outcomeOf(people.listAthletes({}, as(w.owner)))).toBe("ok");
  });
});

describe("trials gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("tron");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("no trials endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.coach]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the board answers", async () => {
    expect(await outcomeOf(people.trialBoard(as(w.owner)))).toBe("ok");
  });
});
