import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { VenueCameraView } from "@academorix/api";

import {
  canAddStream,
  cameraWay,
  codeRanOut,
  consentWords,
  footage,
  maskKey,
  nextSessionChip,
  phoneLine,
  phoneStep,
  setupChip,
  visionLayout,
  wayWords,
} from "../stream-words.ts";

/* Cameras that stream themselves (ACA-2830): connection words, setup status, the masked key, the Vision layout. */

const cam = (over: Partial<VenueCameraView> = {}): VenueCameraView => ({
  id: "vcm_1",
  name: "Padel 1",
  venueId: "res_v",
  spaceId: "res_p1",
  spaceName: "Padel 1",
  connection: "phone",
  recorderId: null,
  recorderName: null,
  state: "idle",
  since: null,
  now: null,
  next: null,
  lastRecording: null,
  pitchShare: null,
  version: 1,
  ...over,
});

describe("cameraWay and wayWords", () => {
  it("names own-stream and phone cameras; anything else is a recorder's", () => {
    assert.equal(cameraWay("own_stream"), "own_stream");
    assert.equal(cameraWay("phone"), "phone");
    assert.equal(cameraWay("recorder"), "recorder");
    assert.equal(cameraWay("something new"), "recorder");
    assert.deepEqual(wayWords({ connection: "own_stream" }), { key: "ownStream" });
    assert.deepEqual(wayWords({ connection: "phone" }), { key: "phone" });
    assert.deepEqual(wayWords({ connection: "recorder" }), { key: null });
  });
});

describe("phoneLine", () => {
  it("an idle phone with nothing booked says it is started from the phone", () => {
    assert.equal(phoneLine(cam()), "fromPhone");
  });
  it("a phone with a next session, recording now or offline keeps the usual line", () => {
    const at = "2026-11-30T18:00:00Z";
    assert.equal(
      phoneLine(
        cam({
          next: { sessionId: "e", teamName: "U14", startsAt: at, endsAt: at, recordingOn: true },
        }),
      ),
      null,
    );
    assert.equal(
      phoneLine(
        cam({
          state: "recording",
          now: { sessionId: "e", teamName: "U14", startsAt: at, endsAt: at, recordingOn: true },
        }),
      ),
      null,
    );
    assert.equal(phoneLine(cam({ state: "offline", since: at })), null);
  });
  it("never changes an own-stream or recorder camera's line", () => {
    assert.equal(phoneLine(cam({ connection: "own_stream" })), null);
    assert.equal(phoneLine(cam({ connection: "recorder" })), null);
  });
});

describe("setupChip and canAddStream", () => {
  it("waits with a spinner until the first picture, then says so (icon + word, never colour alone)", () => {
    assert.deepEqual(setupChip("waiting"), { key: "waiting", tone: "default", busy: true });
    assert.deepEqual(setupChip(undefined), { key: "waiting", tone: "default", busy: true });
    assert.deepEqual(setupChip("picture"), { key: "picture", tone: "success", busy: false });
    assert.deepEqual(setupChip("expired"), { key: "expired", tone: "danger", busy: false });
  });
  it("an own-stream camera is added only once its picture arrived; a phone needs none", () => {
    assert.equal(canAddStream("own_stream", "waiting"), false);
    assert.equal(canAddStream("own_stream", "picture"), true);
    assert.equal(canAddStream("phone", "waiting"), true);
    assert.equal(canAddStream("phone", "expired"), false);
    assert.equal(canAddStream("own_stream", "added"), false);
  });
});

describe("maskKey", () => {
  it("shows the first and last four characters only", () => {
    assert.equal(maskKey("cam_abcdefghijklmnop7Q2F"), `cam_${"•".repeat(16)}7Q2F`);
    assert.equal(maskKey("short"), "•••••");
    assert.ok(!maskKey("cam_secretsecretsecret7Q2F").includes("secret"));
  });
});

describe("codeRanOut and phoneStep", () => {
  it("a code runs out when it expired, was cancelled or its clock reached zero", () => {
    assert.equal(codeRanOut("waiting", 120), false);
    assert.equal(codeRanOut("waiting", 0), true);
    assert.equal(codeRanOut("expired", 30), true);
    assert.equal(codeRanOut("cancelled", 30), true);
  });
  it("names the phone only once it paired with a camera", () => {
    assert.equal(phoneStep("waiting", null), "code");
    assert.equal(phoneStep("paired", null), "code");
    assert.equal(phoneStep("paired", "vcm_9"), "name");
  });
});

describe("the Vision home", () => {
  it("no camera yet is the empty layout; any camera is the running one", () => {
    assert.equal(visionLayout(undefined), "empty");
    assert.equal(visionLayout({ cameras: 0 }), "empty");
    assert.equal(visionLayout({ cameras: 3 }), "running");
  });
  it("a recorded session's consent line is counts only, or unknown", () => {
    assert.deepEqual(consentWords({ withConsent: 13, athletes: 15 }), {
      key: "counts",
      withConsent: 13,
      athletes: 15,
    });
    assert.deepEqual(consentWords({ withConsent: null, athletes: 15 }), { key: "unknown" });
  });
  it("a session with a camera offline warns; else recording is on", () => {
    assert.deepEqual(nextSessionChip({ cameraOffline: true }), {
      key: "cameraOffline",
      tone: "warning",
    });
    assert.deepEqual(nextSessionChip({ cameraOffline: false }), {
      key: "recordingOn",
      tone: "success",
    });
  });
  it("footage is whole hours and minutes", () => {
    assert.deepEqual(footage(135), { hours: 2, minutes: 15 });
    assert.deepEqual(footage(-5), { hours: 0, minutes: 0 });
  });
});
