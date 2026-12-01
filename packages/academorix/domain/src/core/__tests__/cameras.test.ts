import { describe, expect, it } from "vitest";

import {
  CAMERA_NAME_MAX,
  cameraLiveState,
  cameraNameProblem,
  footageMinutes,
  nextSessionForCamera,
  recordingGate,
  sessionForCamera,
  type CameraSession,
} from "../facilities/cameras";

const base = {
  switchesOn: true,
  sessionId: "evt_1",
  recordingOn: true,
  checkedIn: ["ath_a", "ath_b"],
  consented: ["ath_a", "ath_b"],
};

describe("recordingGate (the automatic consent gate)", () => {
  it("arms when every checked-in athlete has a current filming consent", () => {
    expect(recordingGate(base)).toEqual({ arm: true, sessionId: "evt_1", checkedIn: 2 });
  });

  it("stops the moment one checked-in athlete has no consent (a withdrawal or a new arrival)", () => {
    expect(recordingGate({ ...base, consented: ["ath_a"] })).toEqual({
      arm: false,
      hold: "consent_missing",
      missing: 1,
    });
    expect(recordingGate({ ...base, checkedIn: ["ath_a", "ath_b", "ath_c"] })).toEqual({
      arm: false,
      hold: "consent_missing",
      missing: 1,
    });
  });

  it("counts an athlete checked in twice once", () => {
    expect(recordingGate({ ...base, checkedIn: ["ath_a", "ath_a"], consented: ["ath_a"] })).toEqual(
      { arm: true, sessionId: "evt_1", checkedIn: 1 },
    );
  });

  it("a consent for someone not checked in never lets recording through", () => {
    expect(
      recordingGate({ ...base, checkedIn: ["ath_x"], consented: ["ath_a", "ath_b"] }),
    ).toMatchObject({ arm: false, hold: "consent_missing", missing: 1 });
  });

  it("holds with nobody checked in yet", () => {
    expect(recordingGate({ ...base, checkedIn: [], consented: [] })).toMatchObject({
      arm: false,
      hold: "nobody_checked_in",
    });
  });

  it("fails closed on anything it could not read", () => {
    expect(recordingGate({ ...base, checkedIn: null })).toMatchObject({ hold: "unknown" });
    expect(recordingGate({ ...base, consented: null })).toMatchObject({ hold: "unknown" });
  });

  it("switches, session and the session's recording switch come first", () => {
    expect(recordingGate({ ...base, switchesOn: false })).toMatchObject({ hold: "switched_off" });
    expect(recordingGate({ ...base, sessionId: null })).toMatchObject({ hold: "no_session" });
    expect(recordingGate({ ...base, recordingOn: false })).toMatchObject({
      hold: "recording_off",
    });
  });
});

describe("cameraLiveState", () => {
  const off = {
    armed: false,
    connected: false,
    inRecordedSession: false,
    offlineSince: null,
    sessionStart: null,
  };

  it("recording only when armed and connected", () => {
    expect(cameraLiveState({ ...off, armed: true, connected: true }).state).toBe("recording");
    expect(
      cameraLiveState({ ...off, armed: true, connected: true, inRecordedSession: true }),
    ).toEqual({ state: "recording", since: null });
  });

  it("offline during a recorded session without a picture, since the drop or the start", () => {
    expect(
      cameraLiveState({
        ...off,
        inRecordedSession: true,
        offlineSince: "2026-11-12T14:20:00.000Z",
        sessionStart: "2026-11-12T14:00:00.000Z",
      }),
    ).toEqual({ state: "offline", since: "2026-11-12T14:20:00.000Z" });
    expect(
      cameraLiveState({
        ...off,
        inRecordedSession: true,
        connected: null,
        sessionStart: "2026-11-12T14:00:00.000Z",
      }),
    ).toEqual({ state: "offline", since: "2026-11-12T14:00:00.000Z" });
  });

  it("connected but held, and idle between sessions", () => {
    expect(cameraLiveState({ ...off, connected: true, inRecordedSession: true }).state).toBe(
      "connected",
    );
    expect(cameraLiveState({ ...off, connected: true }).state).toBe("connected");
    expect(cameraLiveState(off).state).toBe("idle");
    expect(cameraLiveState({ ...off, connected: null }).state).toBe("idle");
  });
});

describe("sessions of a camera", () => {
  const s = (id: string, start: string, end: string, res = ["res_p1"], status = "scheduled") =>
    ({ id, start, end, resourceIds: res, status }) satisfies CameraSession;
  const spaces = new Set(["res_p1", "res_p1_half"]);
  const at = Date.parse("2026-11-12T14:30:00.000Z");

  it("finds the session running now in the space or a part of it", () => {
    const list = [
      s("evt_b", "2026-11-12T14:00:00.000Z", "2026-11-12T15:00:00.000Z", ["res_p1_half"]),
      s("evt_other", "2026-11-12T14:00:00.000Z", "2026-11-12T15:00:00.000Z", ["res_p2"]),
    ];
    expect(sessionForCamera(list, spaces, at)?.id).toBe("evt_b");
  });

  it("ignores cancelled sessions and picks a stable one in a clash", () => {
    const list = [
      s("evt_c", "2026-11-12T14:10:00.000Z", "2026-11-12T15:00:00.000Z"),
      s("evt_a", "2026-11-12T14:00:00.000Z", "2026-11-12T15:00:00.000Z", ["res_p1"], "cancelled"),
      s("evt_b", "2026-11-12T14:00:00.000Z", "2026-11-12T15:00:00.000Z"),
    ];
    expect(sessionForCamera(list, spaces, at)?.id).toBe("evt_b");
  });

  it("a session ending now is over; the next one is after now", () => {
    const list = [
      s("evt_done", "2026-11-12T13:30:00.000Z", "2026-11-12T14:30:00.000Z"),
      s("evt_next", "2026-11-12T18:00:00.000Z", "2026-11-12T19:00:00.000Z"),
      s("evt_later", "2026-11-13T18:00:00.000Z", "2026-11-13T19:00:00.000Z"),
    ];
    expect(sessionForCamera(list, spaces, at)).toBeNull();
    expect(nextSessionForCamera(list, spaces, at)?.id).toBe("evt_next");
  });

  it("a session starting within the next minute is not running yet: no camera records before its start", () => {
    // A camera arms only inside its session (ACA-2830): a start even one second ahead is still ahead, and a gate run
    // then finds no session and holds; it records from the start itself.
    const soon = [s("evt_soon", "2026-11-12T14:30:01.000Z", "2026-11-12T15:30:00.000Z")];
    expect(sessionForCamera(soon, spaces, at)).toBeNull();
    expect(nextSessionForCamera(soon, spaces, at)?.id).toBe("evt_soon");
    expect(sessionForCamera(soon, spaces, Date.parse("2026-11-12T14:30:01.000Z"))?.id).toBe(
      "evt_soon",
    );
  });
});

describe("cameraNameProblem", () => {
  it("needs 1 to 60 characters", () => {
    expect(cameraNameProblem("Pitch 1 north")).toBeNull();
    expect(cameraNameProblem("   ")).not.toBeNull();
    expect(cameraNameProblem(42)).not.toBeNull();
    expect(cameraNameProblem("x".repeat(CAMERA_NAME_MAX + 1))).not.toBeNull();
  });
});

describe("footageMinutes", () => {
  it("adds closed and open windows since a moment, whole minutes", () => {
    const now = Date.parse("2026-11-12T15:00:00.000Z");
    expect(
      footageMinutes(
        [
          { armedAt: "2026-11-12T14:00:00.000Z", stoppedAt: "2026-11-12T14:30:30.000Z" },
          { armedAt: "2026-11-12T14:50:00.000Z", stoppedAt: null },
          { armedAt: "2026-10-01T10:00:00.000Z", stoppedAt: "2026-10-01T11:00:00.000Z" },
        ],
        Date.parse("2026-11-01T00:00:00.000Z"),
        now,
      ),
    ).toBe(40);
  });
});
