import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RecorderView, VenueCameraView } from "@academorix/api";

import {
  cameraOrder,
  clockLeft,
  codeSymbols,
  leadNotice,
  percentLeft,
  pitchPart,
  stateChip,
  stateLine,
} from "../camera-words.ts";

/* The Cameras page's pure helpers (ACA-2832): state chips, the lead notice, the order, the code display. */

const cam = (over: Partial<VenueCameraView> = {}): VenueCameraView => ({
  id: "vcm_1",
  name: "Pitch 1 north",
  venueId: "res_v",
  spaceId: "res_p1",
  spaceName: "Pitch 1",
  connection: "recorder",
  recorderId: "rcb_1",
  recorderName: "Equipment room",
  state: "idle",
  since: null,
  now: null,
  next: null,
  lastRecording: null,
  pitchShare: null,
  version: 1,
  ...over,
});

const rec = (over: Partial<RecorderView> = {}): RecorderView => ({
  id: "rcb_1",
  name: "Equipment room",
  venueId: "res_v",
  online: true,
  lastSeenAt: "2026-11-12T16:48:00.000Z",
  pairedAt: "2026-11-01T10:00:00.000Z",
  softwareVersion: "1.0.0",
  bufferUsedBytes: 0,
  bufferCapBytes: 0,
  pendingUploads: 0,
  lostFiles: 0,
  found: [],
  version: 1,
  ...over,
});

describe("state chips: an icon and a word, never colour alone", () => {
  it("every state has a tone, an icon and a word", () => {
    assert.deepEqual(stateChip("recording", null), {
      tone: "success",
      icon: "dot",
      key: "recording",
      since: null,
    });
    assert.equal(stateChip("offline", "2026-11-12T14:20:00Z").key, "offline");
    assert.equal(stateChip("offline", null).key, "offlineNoTime");
    assert.equal(stateChip("unreachable", "2026-11-12T16:48:00Z").tone, "danger");
    assert.equal(stateChip("unreachable", null).key, "unreachableNoTime");
    assert.equal(stateChip("idle", null).icon, "pause");
  });

  it("the line says what it records now, what comes next, or why it can't", () => {
    const line = {
      sessionId: "evt_1",
      teamName: "U10 Boys",
      startsAt: "a",
      endsAt: "b",
      recordingOn: true,
    };
    assert.deepEqual(stateLine(cam({ state: "recording", now: line })), {
      key: "until",
      team: "U10 Boys",
      time: "b",
    });
    assert.deepEqual(stateLine(cam({ state: "idle", next: line })), {
      key: "next",
      team: "U10 Boys",
      time: "a",
    });
    assert.deepEqual(stateLine(cam({ state: "offline" })), { key: "noPicture" });
    assert.deepEqual(stateLine(cam({ state: "unreachable" })), { key: "recorderOffline" });
    assert.deepEqual(stateLine(cam()), { key: "nothing" });
  });
});

describe("the lead notice", () => {
  it("an offline recorder with cameras comes first", () => {
    const n = leadNotice(
      [cam({ state: "unreachable" }), cam({ id: "vcm_2", state: "offline" })],
      [rec({ online: false })],
    );
    assert.equal(n?.kind, "recorder");
  });

  it("else the first camera offline in a session, with its team", () => {
    const now = {
      sessionId: "evt_1",
      teamName: "U10 Boys",
      startsAt: "a",
      endsAt: "b",
      recordingOn: true,
    };
    const n = leadNotice([cam({ state: "offline", since: "t", now })], [rec()]);
    assert.deepEqual(n && n.kind === "camera" ? [n.since, n.team, n.cover] : null, [
      "t",
      "U10 Boys",
      null,
    ]);
  });

  it("says which one camera still records the session and how much of the pitch it sees (ACA-2831)", () => {
    const now = {
      sessionId: "evt_1",
      teamName: "U10 Boys",
      startsAt: "a",
      endsAt: "b",
      recordingOn: true,
    };
    const south = cam({ id: "vcm_s", name: "Pitch 1 south", state: "offline", since: "t", now });
    const north = cam({
      id: "vcm_n",
      name: "Pitch 1 north",
      state: "recording",
      now,
      pitchShare: 0.78,
    });
    const n = leadNotice([north, south], [rec()]);
    assert.deepEqual(n && n.kind === "camera" ? [n.camera.id, n.cover] : null, [
      "vcm_s",
      { name: "Pitch 1 north", percent: 78 },
    ]);
    // A cover that sees the whole pitch, or isn't marked, is named without a share.
    const whole = leadNotice([{ ...north, pitchShare: 0.99 }, south], [rec()]);
    assert.deepEqual(whole && whole.kind === "camera" ? whole.cover : null, {
      name: "Pitch 1 north",
      percent: null,
    });
    // Another space, another session, or two cameras still recording: no "only" to say.
    const elsewhere = leadNotice([{ ...north, spaceId: "res_p2" }, south], [rec()]);
    assert.equal(elsewhere && elsewhere.kind === "camera" ? elsewhere.cover : "x", null);
    const otherSession = leadNotice(
      [{ ...north, now: { ...now, sessionId: "evt_2" } }, south],
      [rec()],
    );
    assert.equal(otherSession && otherSession.kind === "camera" ? otherSession.cover : "x", null);
    const two = leadNotice([north, { ...north, id: "vcm_x", name: "Corner" }, south], [rec()]);
    assert.equal(two && two.kind === "camera" ? two.cover : "x", null);
  });

  it("a recorder with no cameras, or all well: no notice", () => {
    assert.equal(leadNotice([], [rec({ online: false })]), null);
    assert.equal(leadNotice([cam({ state: "recording" })], [rec()]), null);
  });
});

describe("how much of the pitch a camera sees (ACA-2831)", () => {
  it("says a part as a whole percent, and nothing for the whole pitch or an unmarked camera", () => {
    assert.equal(pitchPart(0.78), 78);
    assert.equal(pitchPart(0.123), 12);
    assert.equal(pitchPart(0.98), null);
    assert.equal(pitchPart(1), null);
    assert.equal(pitchPart(null), null);
    assert.equal(pitchPart(Number.NaN), null);
  });
});

describe("order and the pairing code", () => {
  it("cameras that need a look come first, then by name", () => {
    const list = [
      cam({ name: "B", state: "idle" }),
      cam({ name: "A", state: "offline" }),
      cam({ name: "C", state: "unreachable" }),
    ];
    assert.deepEqual(
      [...list].sort(cameraOrder).map((c) => c.name),
      ["C", "A", "B"],
    );
  });

  it("the code shows as six boxes and its time as m:ss and a share of 10 minutes", () => {
    assert.deepEqual(codeSymbols("K7M-4Q9"), ["K", "7", "M", "4", "Q", "9"]);
    assert.equal(clockLeft(581), "9:41");
    assert.equal(clockLeft(-3), "0:00");
    assert.equal(percentLeft(300), 50);
    assert.equal(percentLeft(900), 100);
  });
});
