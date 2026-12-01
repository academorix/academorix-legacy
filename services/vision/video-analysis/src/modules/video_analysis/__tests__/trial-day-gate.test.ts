import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MODULE_SERVER_GATES } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, people, video_analysis } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import {
  declaredEndpoints,
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate } from "../functions/gate.function";
import { setTenantFlag } from "../../../__tests__/test-world";

/*
 * Trial-day video belongs to the trials module (ACA-2583): with `trials` off for an academy, every
 * trial-day endpoint refuses with `module_off` before the video capability checks and before it
 * reads or writes anything, even with `video.analysis` and `video.trialDay` on. With the module on,
 * the capabilities decide as before (trial-day.test.ts). The request guardian's own trial video
 * consent (people's trial-video.ts, ACA-2584) is in the same module's paths but open on purpose
 * (the map's `open` for `trials`): it keeps answering while trials is off.
 */

const OFF = "module_off";
const FILE = join(__dirname, "../../trial_day/actions/trial-day-api.action.ts");
const as = (authData: AuthData) => ({ authData });

/** Switches `trials` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "trials", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/**
 * The trials endpoints OPEN ON PURPOSE (the map's `open` for `trials`): the request guardian's own
 * trial video consent (ACA-2584), never refused by the module switch.
 */
function openCalls(): Record<string, (a: AuthData) => Promise<unknown>> {
  const candidateId = newPublicId("trialCandidate");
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

/** Every trial-day endpoint, with a well-typed request (the gate answers first). */
function calls(): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const slotId = newPublicId("trialSlot");
  const id = newPublicId("videoTrialSession");
  return {
    trialVideoSlot: (a) => video_analysis.trialVideoSlot({ slotId }, as(a)),
    createTrialVideo: (a) =>
      video_analysis.createTrialVideo({ idempotencyKey: k(), slotId }, as(a)),
    requestTrialVideoUpload: (a) =>
      video_analysis.requestTrialVideoUpload(
        { idempotencyKey: k(), id, name: "t.mp4", mime: "video/mp4", sizeBytes: 1 },
        as(a),
      ),
    trialVideoUploaded: (a) =>
      video_analysis.trialVideoUploaded({ idempotencyKey: k(), id }, as(a)),
    setTrialTrack: (a) =>
      video_analysis.setTrialTrack(
        { idempotencyKey: k(), id, trackId: "t1", candidateId: null },
        as(a),
      ),
    assessTrialVideo: (a) => video_analysis.assessTrialVideo({ idempotencyKey: k(), id }, as(a)),
    deleteTrialVideo: (a) => video_analysis.deleteTrialVideo({ idempotencyKey: k(), id }, as(a)),
    trialistVideo: (a) =>
      video_analysis.trialistVideo({ candidateId: newPublicId("trialCandidate") }, as(a)),
    playTrialClipLink: (a) =>
      video_analysis.playTrialClipLink({ id: newPublicId("videoTrialClip") }, as(a)),
    trialVideoSettings: (a) => video_analysis.trialVideoSettings(as(a)),
    saveTrialVideoSettings: (a) =>
      video_analysis.saveTrialVideoSettings({ idempotencyKey: k(), retentionDays: 7 }, as(a)),
  };
}

async function setVideo(tenantId: string, value: boolean | null) {
  await setTenantFlag(tenantId, "video.analysis", value);
  await setTenantFlag(tenantId, "video.trialDay", value);
}

describe("trial-day gate: the trials module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("tdgate");
    await setVideo(w.tenantId, true);
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
    await setVideo(w.tenantId, null);
  });

  it("every exposed trial-day endpoint is in this test, and each goes through the gated caller", () => {
    expect(exposedEndpoints([FILE])).toEqual(Object.keys(calls()).sort());
    // trialDayCaller is the map's `calls` for `trials`: each endpoint counts through it
    expect(endpointsGatedAs([FILE], "trials")).toEqual(Object.keys(calls()).sort());
    expect(endpointsGatedAs(moduleFiles("trials"), "trials")).toEqual(moduleEndpoints("trials"));
    // the guardian's own consent endpoints are the map's open-on-purpose list for `trials`: in the
    // module's paths, not gated, and so not in moduleEndpoints
    const open = Object.keys(openCalls()).sort();
    expect(Object.keys(MODULE_SERVER_GATES.trials.open).sort()).toEqual(open);
    const trialsPaths = moduleFiles("trials").flatMap((f) => exposedEndpoints([f]));
    for (const name of open) {
      expect(trialsPaths).toContain(name);
      expect(endpointsGatedAs(moduleFiles("trials"), "trials")).not.toContain(name);
      expect(moduleEndpoints("trials")).not.toContain(name);
    }
    for (const e of declaredEndpoints(FILE).filter((x) => x.exposed))
      expect({ name: e.name, gated: e.body.includes("await trialDayCaller()") }).toEqual({
        name: e.name,
        gated: true,
      });
    const caller = readFileSync(FILE, "utf8").split("async function trialDayCaller()")[1] ?? "";
    expect(caller.slice(0, caller.indexOf("}")).replace(/\s+/g, " ")).toContain(
      'const a = tenantCaller(); await gate.requireModule("trials", a.tenantID); await requireVideoOn(a);',
    );
  });

  it("refuses every one with module_off, for every role", async () => {
    for (const who of [w.owner, w.frontDesk, w.coach]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  // CTO ruling 30 Nov: a guardian can always see and withdraw consent.
  it("the guardian's own trial video consent endpoints still answer (open on purpose)", async () => {
    const guardian = w.guardianAuth(newPublicId("user"));
    for (const who of [guardian, w.owner, w.frontDesk]) {
      for (const [name, call] of Object.entries(openCalls())) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
    // video.trialDay is on here, so a guardian with no trial request reads an empty list
    expect(await people.myTrialVideoConsents(as(guardian))).toMatchObject({ items: [] });
  });
});

describe("trial-day gate: the trials module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("tdon");
    await setVideo(w.tenantId, true);
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
    await setVideo(w.tenantId, null);
  });

  it("no trial-day endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.frontDesk]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the settings answer", async () => {
    expect(await outcomeOf(video_analysis.trialVideoSettings(as(w.owner)))).toBe("ok");
  });
});
