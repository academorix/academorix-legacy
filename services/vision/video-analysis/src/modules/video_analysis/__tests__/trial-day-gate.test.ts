import { readFileSync } from "node:fs";
import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, video_analysis } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import type { AuthData } from "../../../../../../lib/auth-data";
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
} from "../../../../../../lib/testing";
import { gate } from "../functions/gate";
import { setTenantFlag } from "../../../__tests__/test-world";

/*
 * Trial-day video belongs to the trials module (ACA-2583): with `trials` off for an academy, every
 * trial-day endpoint refuses with `module_off` before the video capability checks and before it
 * reads or writes anything, even with `video.analysis` and `video.trialDay` on. With the module on,
 * the capabilities decide as before (trial-day.test.ts).
 */

const OFF = "module_off";
const FILE = join(__dirname, "../../trial_day/actions/trial-day-api.ts");
const as = (authData: AuthData) => ({ authData });

/** Switches `trials` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "trials", value), {
    authData: gateTestOperator,
  });
  gate.reset();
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
