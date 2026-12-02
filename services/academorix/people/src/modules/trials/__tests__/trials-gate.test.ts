import { join } from "node:path";

import { MODULE_SERVER_GATES } from "@academorix/api";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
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
import type { SubmitRequest } from "../../crm/actions/registrations.action";
import { gate } from "../../people/functions/gate.function";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  consentFormTemplate,
  draft,
  idem,
  letters,
  paperScan,
  type TestWorld,
} from "../../../__tests__/testing";

/*
 * The trials module gate (ACA-2583): with `trials` off for an academy, every exposed trials
 * endpoint (the board, slots, invitations, attendance, decisions, conversion and the staff record
 * of the trialist's video consent) refuses with `module_off` before it reads or writes anything,
 * for every role. The rest of people keeps answering. With the module on, nothing is refused by
 * the gate. The request guardian's own trial video consent (ACA-2584) is open on purpose (the
 * map's `open` for `trials`) and keeps answering while trials is off. Trial-day video
 * (video-analysis) has its own test: coaching/video-analysis/trial-day-gate.test.ts.
 */

const OFF = "module_off";
const FILES = [
  join(__dirname, "../actions/trials.action.ts"),
  join(__dirname, "../actions/trial-video.action.ts"),
];
const TRIAL_DAY = join(
  __dirname,
  "../../../../../../vision/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
);
const as = (authData: AuthData) => ({ authData });
const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

/** Switches `trials` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "trials", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Switches trial-day video (`video.trialDay`) for one academy; the consent endpoints need it. */
async function setTrialDay(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "video.trialDay",
      value,
      reason: "test",
    },
    { authData: gateTestOperator },
  );
}

/** Every gated trials endpoint, with a well-typed request (the gate answers first). */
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

/**
 * The trials endpoints OPEN ON PURPOSE (the map's `open` for `trials`): the request guardian's own
 * trial video consent (ACA-2584), never refused by the module switch.
 */
function openCalls(candidateId: string): Record<string, (a: AuthData) => Promise<unknown>> {
  return {
    // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
    myTrialVideoConsents: (a) => people.myTrialVideoConsents(as(a)),
    // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
    setMyTrialVideoConsent: (a) =>
      people.setMyTrialVideoConsent({ idempotencyKey: idem(), candidateId, granted: false }, as(a)),
    // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
    trialVideoPaperFormFileUrl: (a) => people.trialVideoPaperFormFileUrl({ candidateId }, as(a)),
  };
}

const OPEN_ON_PURPOSE = Object.keys(openCalls(newPublicId("trialCandidate"))).sort();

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
    // gated ones in `calls`, the guardian's own consent endpoints open on purpose in `openCalls`
    expect(exposedEndpoints(FILES)).toEqual([...Object.keys(calls(w)), ...OPEN_ON_PURPOSE].sort());
    expect(endpointsGatedAs(FILES, "trials")).toEqual(Object.keys(calls(w)).sort());
    // the map lists exactly these as open on purpose, each with its reason
    expect(Object.keys(MODULE_SERVER_GATES.trials.open).sort()).toEqual(OPEN_ON_PURPOSE);
    for (const reason of Object.values(MODULE_SERVER_GATES.trials.open))
      expect(reason.length).toBeGreaterThan(0);
    // every exposed endpoint of the module's paths (a new file under trials/ included, and the
    // trial-day video endpoints), minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("trials"), "trials")).toEqual(moduleEndpoints("trials"));
    expect(moduleEndpoints("trials")).toEqual(
      [...Object.keys(calls(w)), ...exposedEndpoints([TRIAL_DAY])].sort(),
    );
    for (const name of OPEN_ON_PURPOSE) expect(moduleEndpoints("trials")).not.toContain(name);
  });

  it("refuses every one with module_off, for every role", async () => {
    for (const who of [w.owner, w.admin, w.frontDesk, w.coach]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("the open-on-purpose endpoints are never refused with module_off, for any role", async () => {
    const guardian = w.guardianAuth(newPublicId("user"));
    for (const who of [guardian, w.owner, w.frontDesk, w.coach]) {
      for (const [name, call] of Object.entries(openCalls(newPublicId("trialCandidate")))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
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

describe("trials gate: the guardian's trial video consent answers while the module is off", () => {
  let w: TestWorld;
  let kid = "";
  let asGuardian: AuthData;

  beforeAll(async () => {
    w = await buildTestWorld("trconsent");
    await setTrialDay(w.tenantId, true);
    await setModule(w.tenantId, true);
    // With trials on: a slot, a trialist, a signed paper form on file, and the trial request of a
    // family account behind it (linked as a converted trial would be, as trial-video.test does).
    const slot = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: w.teams.u10.id,
        startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        durationMinutes: 60,
        capacity: 4,
      },
      as(w.frontDesk),
    );
    kid = (
      await people.inviteTrialCandidate(
        {
          idempotencyKey: idem(),
          slotId: slot.id,
          child: {
            firstName: "Lina",
            lastName: `Gate${letters()}`,
            dateOfBirth: dob(10),
            gender: "female",
          },
          guardian: {
            firstName: "Huda",
            lastName: "Gate",
            email: `huda.${letters()}@example.com`,
            phone: null,
          },
        },
        as(w.frontDesk),
      )
    ).id;
    const form = await consentFormTemplate(w.owner);
    await people.recordTrialVideoConsent(
      {
        idempotencyKey: idem(),
        candidateId: kid,
        granted: true,
        givenBy: "guardian",
        textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
        paperForm: {
          fileId: await paperScan(w.tenantId, w.frontDesk),
          formTemplateId: form.id,
          formVersion: form.version,
        },
        attest: true,
        attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
      },
      as(w.frontDesk),
    );
    const fam = await people.createAthlete(draft(w.teams.u10.id), as(w.frontDesk));
    const huda = fam.guardians[0]?.userId;
    if (huda === undefined) throw new Error("expected a guardian on the family athlete");
    await w.claim(huda);
    asGuardian = w.guardianAuth(huda, "Huda Gate");
    const request: SubmitRequest = {
      idempotencyKey: idem(),
      child: {
        firstName: "Lina",
        lastName: `Gate${letters()}`,
        dateOfBirth: dob(10),
        gender: "female",
      },
      guardian: {
        firstName: "Huda",
        lastName: "Gate",
        email: `huda.${letters()}@example.com`,
        phone: null,
      },
      sportKey: "football",
      preferredTeamId: w.teams.u10.id,
      marketingConsent: false,
      acceptTerms: true,
    };
    const reg = await people.submitRegistration(request, as(asGuardian));
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute("UPDATE trial_candidates SET registration_id = ? WHERE id = ?", [
        fromPublicId("registration", reg.id),
        fromPublicId("trialCandidate", kid),
      ]),
    );
    // Then the academy switches trials off.
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
    await setTrialDay(w.tenantId, null);
  });

  it("trials is off: the board refuses with module_off", async () => {
    expect(await outcomeOf(people.trialBoard(as(w.owner)))).toBe(OFF);
  });

  // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
  it("the guardian sees the consent, opens the signed form and withdraws it", async () => {
    const mine = await people.myTrialVideoConsents(as(asGuardian));
    expect(mine.textVersion).toBe(TRIAL_VIDEO_CONSENT_TEXT_VERSION);
    expect(mine.items.find((i) => i.candidateId === kid)).toMatchObject({
      candidateId: kid,
      canDecide: true,
      consent: { granted: true, givenBy: "paper_form" },
    });

    const scan = await people.trialVideoPaperFormFileUrl({ candidateId: kid }, as(asGuardian));
    expect(scan.url).toMatch(/^https?:\/\//);

    const no = await people.setMyTrialVideoConsent(
      { idempotencyKey: idem(), candidateId: kid, granted: false },
      as(asGuardian),
    );
    expect(no).toMatchObject({ granted: false, givenBy: "guardian", valid: false });

    const after = await people.myTrialVideoConsents(as(asGuardian));
    expect(after.items.find((i) => i.candidateId === kid)).toMatchObject({
      consent: { granted: false, givenBy: "guardian" },
    });
  });

  it("each open-on-purpose endpoint answers for the guardian while trials is off", async () => {
    for (const [name, call] of Object.entries(openCalls(kid))) {
      expect({ name, c: await outcomeOf(call(asGuardian)) }).not.toEqual({ name, c: OFF });
    }
    expect(await outcomeOf(people.myTrialVideoConsents(as(asGuardian)))).toBe("ok");
    expect(
      await outcomeOf(
        people.setMyTrialVideoConsent(
          { idempotencyKey: idem(), candidateId: kid, granted: false },
          as(asGuardian),
        ),
      ),
    ).toBe("ok");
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
