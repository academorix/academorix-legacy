import { describe, expect, it } from "vitest";

import { recordingGate, type CameraSession } from "../facilities/cameras";
import {
  formatPairingCode,
  isRecorderCredential,
  leaseValidUntil,
  normalisePairingCode,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_TTL_MS,
  pairingCodeFrom,
  pairingCodeRedeemable,
  pairingCodeState,
  pairingSecondsLeft,
  RECORDER_OFFLINE_AFTER_MS,
  recorderCameraState,
  recorderOnline,
  recorderWindows,
  RECORDING_MAX_BYTES,
  RECORDING_RETENTION_DAYS,
  RECORDING_SLACK_MS,
  recordingUploadDecision,
  type RecordingUploadInput,
} from "../facilities/recorder";

/* The venue recorder (ACA-2832): pairing codes, the windows a recorder records and the server's upload decision. */

const T0 = Date.parse("2026-11-12T14:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

describe("pairing codes", () => {
  it("are 6 symbols from an alphabet with no look-alikes, shown as two groups of three", () => {
    for (const ch of "0O1IL2Z5S8B") expect(PAIRING_CODE_ALPHABET).not.toContain(ch);
    let i = 0;
    const code = pairingCodeFrom(() => i++);
    expect(code).toBe("ACDEFG");
    expect(formatPairingCode("K7M4Q9")).toBe("K7M-4Q9");
  });

  it("an out-of-range random index never leaves the alphabet", () => {
    expect(pairingCodeFrom(() => 999)).toBe("999999");
    expect(pairingCodeFrom(() => -3)).toBe("AAAAAA");
  });

  it("typing is forgiving: spaces, a dash and lower case are fine; anything else is not a code", () => {
    expect(normalisePairingCode("k7m-4q9")).toBe("K7M4Q9");
    expect(normalisePairingCode(" K7M 4Q9 ")).toBe("K7M4Q9");
    expect(normalisePairingCode("K7M4Q")).toBeNull();
    expect(normalisePairingCode("K7M4Q90")).toBeNull();
    expect(normalisePairingCode("K0M4Q9")).toBeNull();
    expect(normalisePairingCode(42)).toBeNull();
  });

  it("work for 10 minutes and once; a cancelled code is never redeemable", () => {
    const fresh = { expiresAt: iso(T0 + PAIRING_CODE_TTL_MS), usedAt: null, revokedAt: null };
    expect(pairingCodeState(fresh, T0)).toBe("waiting");
    expect(pairingCodeRedeemable(fresh, T0 + PAIRING_CODE_TTL_MS - 1)).toBe(true);
    expect(pairingCodeState(fresh, T0 + PAIRING_CODE_TTL_MS)).toBe("expired");
    expect(pairingCodeRedeemable(fresh, T0 + PAIRING_CODE_TTL_MS)).toBe(false);
    const used = { ...fresh, usedAt: iso(T0 + MIN) };
    expect(pairingCodeState(used, T0 + 2 * MIN)).toBe("paired");
    expect(pairingCodeState(used, T0 + PAIRING_CODE_TTL_MS + MIN)).toBe("paired");
    expect(pairingCodeRedeemable(used, T0 + 2 * MIN)).toBe(false);
    const cancelled = { ...fresh, revokedAt: iso(T0 + MIN) };
    expect(pairingCodeState(cancelled, T0 + 2 * MIN)).toBe("cancelled");
    expect(pairingCodeRedeemable(cancelled, T0 + 2 * MIN)).toBe(false);
  });

  it("count down in whole seconds and stop at zero", () => {
    const c = { expiresAt: iso(T0 + PAIRING_CODE_TTL_MS), usedAt: null, revokedAt: null };
    expect(pairingSecondsLeft(c, T0)).toBe(600);
    expect(pairingSecondsLeft(c, T0 + 19_500)).toBe(581);
    expect(pairingSecondsLeft(c, T0 + PAIRING_CODE_TTL_MS + 1)).toBe(0);
  });
});

describe("recorder credential and health", () => {
  it("has a fixed shape checked before any lookup", () => {
    expect(isRecorderCredential(`rec_${"a".repeat(43)}`)).toBe(true);
    expect(isRecorderCredential(`rec_${"a".repeat(42)}`)).toBe(false);
    expect(isRecorderCredential(`amx_${"a".repeat(43)}`)).toBe(false);
    expect(isRecorderCredential(undefined)).toBe(false);
  });

  it("is online only while it reported recently", () => {
    expect(recorderOnline(null, T0)).toBe(false);
    expect(recorderOnline(iso(T0 - MIN), T0)).toBe(true);
    expect(recorderOnline(iso(T0 - RECORDER_OFFLINE_AFTER_MS), T0)).toBe(false);
  });

  it("a camera reads unreachable while its recorder is offline, whatever it last said", () => {
    const base = {
      recorderLastSeenAt: iso(T0 - 10 * MIN),
      picture: true,
      offlineSince: null,
      leased: true,
      inRecordedSession: true,
      sessionStart: iso(T0 - 30 * MIN),
    };
    expect(recorderCameraState(base, T0)).toEqual({
      state: "unreachable",
      since: iso(T0 - 10 * MIN),
    });
    const online = { ...base, recorderLastSeenAt: iso(T0 - 20_000) };
    expect(recorderCameraState(online, T0).state).toBe("recording");
    expect(recorderCameraState({ ...online, picture: false }, T0)).toEqual({
      state: "offline",
      since: iso(T0 - 30 * MIN),
    });
    expect(
      recorderCameraState({ ...online, picture: false, offlineSince: iso(T0 - 5 * MIN) }, T0),
    ).toEqual({ state: "offline", since: iso(T0 - 5 * MIN) });
    expect(
      recorderCameraState({ ...online, leased: false, inRecordedSession: false }, T0).state,
    ).toBe("connected");
    expect(
      recorderCameraState({ ...online, picture: null, leased: false, inRecordedSession: false }, T0)
        .state,
    ).toBe("idle");
  });
});

const session = (
  id: string,
  startMin: number,
  endMin: number,
  res: string[],
  status = "scheduled",
) =>
  ({
    id,
    start: iso(T0 + startMin * MIN),
    end: iso(T0 + endMin * MIN),
    resourceIds: res,
    status,
  }) satisfies CameraSession;

describe("recorderWindows: only booked sessions with recording on", () => {
  const cams = [
    { id: "vcm_a", spaceIds: new Set(["res_p1"]) },
    { id: "vcm_b", spaceIds: new Set(["res_p2", "res_p2a"]) },
  ];

  it("a booked session in the camera's space with recording on is a window; nothing else is", () => {
    const sessions = [
      session("evt_1", 60, 120, ["res_p1"]),
      session("evt_2", 60, 120, ["res_p2a"]),
      session("evt_off", 60, 120, ["res_p1"]),
      session("evt_cancelled", 60, 120, ["res_p1"], "cancelled"),
      session("evt_elsewhere", 60, 120, ["res_pool"]),
      session("evt_past", -120, -60, ["res_p1"]),
      session("evt_far", 25 * 60, 26 * 60, ["res_p1"]),
    ];
    const on = new Set(["evt_1", "evt_2", "evt_cancelled", "evt_elsewhere", "evt_past", "evt_far"]);
    expect(recorderWindows(cams, sessions, on, T0)).toEqual([
      {
        cameraId: "vcm_a",
        sessionId: "evt_1",
        startsAt: iso(T0 + 60 * MIN),
        endsAt: iso(T0 + 120 * MIN),
      },
      {
        cameraId: "vcm_b",
        sessionId: "evt_2",
        startsAt: iso(T0 + 60 * MIN),
        endsAt: iso(T0 + 120 * MIN),
      },
    ]);
  });

  it("a session already running is still a window; one session over two cameras is two windows", () => {
    const sessions = [session("evt_now", -10, 50, ["res_p1", "res_p2"])];
    expect(
      recorderWindows(cams, sessions, new Set(["evt_now"]), T0).map((w) => w.cameraId),
    ).toEqual(["vcm_a", "vcm_b"]);
  });

  it("recording never switched on: no window at all", () => {
    expect(recorderWindows(cams, [session("evt_1", 60, 120, ["res_p1"])], new Set(), T0)).toEqual(
      [],
    );
  });

  it("a lease runs to the session's end plus the slack", () => {
    expect(leaseValidUntil(iso(T0))).toBe(iso(T0 + RECORDING_SLACK_MS));
  });
});

describe("recordingUploadDecision: the server decides every file again", () => {
  const s = session("evt_1", 0, 60, ["res_p1"]);
  const armed = recordingGate({
    switchesOn: true,
    sessionId: "evt_1",
    recordingOn: true,
    checkedIn: ["ath_a", "ath_b"],
    consented: ["ath_a", "ath_b"],
  });
  const ok: RecordingUploadInput = {
    switchesOn: true,
    cameraActive: true,
    session: s,
    recordingOn: true,
    leaseIssuedAt: iso(T0 + 4 * MIN),
    startedAt: iso(T0 + 5 * MIN),
    endedAt: iso(T0 + 20 * MIN),
    sizeBytes: 500_000_000,
    gate: armed,
    now: T0 + 25 * MIN,
  };

  it("uploads a file of an armed session that lies inside it and started after its lease", () => {
    expect(recordingUploadDecision(ok)).toEqual({ decision: "upload" });
  });

  it("a child without consent checked in (even while the box was offline): the whole file goes", () => {
    const gate = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: ["ath_a", "ath_b", "ath_late"],
      consented: ["ath_a", "ath_b"],
    });
    expect(recordingUploadDecision({ ...ok, gate })).toEqual({
      decision: "discard",
      reason: "consent_missing",
    });
  });

  it("no lease before the file started: discarded, so nothing records 'just in case'", () => {
    expect(recordingUploadDecision({ ...ok, leaseIssuedAt: null })).toEqual({
      decision: "discard",
      reason: "no_lease",
    });
    expect(
      recordingUploadDecision({ ...ok, leaseIssuedAt: iso(T0 + 5 * MIN + RECORDING_SLACK_MS + 1) }),
    ).toEqual({ decision: "discard", reason: "no_lease" });
  });

  it("the switches or an unreadable gate answer later: the box keeps the file and asks again", () => {
    expect(recordingUploadDecision({ ...ok, switchesOn: false })).toEqual({
      decision: "later",
      reason: "switched_off",
    });
    const unknown = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: null,
      consented: null,
    });
    expect(recordingUploadDecision({ ...ok, gate: unknown })).toEqual({
      decision: "later",
      reason: "unknown",
    });
  });

  it("refuses for good what can never become right", () => {
    expect(recordingUploadDecision({ ...ok, cameraActive: false }).decision).toBe("discard");
    expect(recordingUploadDecision({ ...ok, session: null })).toEqual({
      decision: "discard",
      reason: "no_session",
    });
    expect(recordingUploadDecision({ ...ok, session: { ...s, status: "cancelled" } })).toEqual({
      decision: "discard",
      reason: "no_session",
    });
    expect(recordingUploadDecision({ ...ok, recordingOn: false })).toEqual({
      decision: "discard",
      reason: "recording_off",
    });
    expect(
      recordingUploadDecision({ ...ok, endedAt: iso(T0 + 60 * MIN + RECORDING_SLACK_MS + 1) }),
    ).toEqual({ decision: "discard", reason: "outside_session" });
    expect(recordingUploadDecision({ ...ok, endedAt: ok.startedAt })).toEqual({
      decision: "discard",
      reason: "outside_session",
    });
    expect(recordingUploadDecision({ ...ok, sizeBytes: 0 })).toEqual({
      decision: "discard",
      reason: "bad_size",
    });
    expect(recordingUploadDecision({ ...ok, sizeBytes: RECORDING_MAX_BYTES + 1 })).toEqual({
      decision: "discard",
      reason: "bad_size",
    });
    expect(
      recordingUploadDecision({ ...ok, now: T0 + (RECORDING_RETENTION_DAYS + 1) * 86_400_000 }),
    ).toEqual({ decision: "discard", reason: "too_old" });
  });

  it("nobody checked in: nothing is kept", () => {
    const gate = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: [],
      consented: [],
    });
    expect(recordingUploadDecision({ ...ok, gate })).toEqual({
      decision: "discard",
      reason: "nobody_checked_in",
    });
  });
});
