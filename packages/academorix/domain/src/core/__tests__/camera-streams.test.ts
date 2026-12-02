import { describe, expect, it } from "vitest";

import { recordingGate } from "../facilities/cameras";
import {
  consentLine,
  isPhoneCredential,
  keyTail,
  monthStart,
  nextMonthStart,
  phoneRecordState,
  STREAM_RESUME_AFTER_MS,
  streamAddressFits,
  streamArmAction,
  streamDraftUntil,
  streamSetupState,
} from "../facilities/camera-streams";

const NOW = Date.parse("2026-11-29T17:00:00Z");
const armed = recordingGate({
  switchesOn: true,
  sessionId: "evt_a",
  recordingOn: true,
  checkedIn: ["ath_1", "ath_2"],
  consented: ["ath_1", "ath_2"],
});
const missing = recordingGate({
  switchesOn: true,
  sessionId: "evt_a",
  recordingOn: true,
  checkedIn: ["ath_1", "ath_2"],
  consented: ["ath_1"],
});
const unknown = recordingGate({
  switchesOn: true,
  sessionId: "evt_a",
  recordingOn: true,
  checkedIn: null,
  consented: null,
});
const off = recordingGate({
  switchesOn: false,
  sessionId: "evt_a",
  recordingOn: true,
  checkedIn: ["ath_1"],
  consented: ["ath_1"],
});

describe("stream keys and addresses", () => {
  it("keeps only the last four characters, and none of a short key", () => {
    expect(keyTail("abcdefghijklmnop7Q2F")).toBe("7Q2F");
    expect(keyTail("short")).toBeNull();
  });

  it("accepts rtmps on 443 and srt with a passphrase only", () => {
    expect(streamAddressFits("rtmps", "rtmps://live.example.com:443/live/")).toBe(true);
    expect(streamAddressFits("rtmps", "rtmps://live.example.com/live/")).toBe(true);
    expect(streamAddressFits("rtmps", "rtmp://live.example.com/live/")).toBe(false);
    expect(streamAddressFits("rtmps", "rtmps://live.example.com:1935/live/")).toBe(false);
    expect(streamAddressFits("rtmps", "rtmps://u:p@live.example.com/live/")).toBe(false);
    expect(streamAddressFits("srt", "srt://live.example.com:778?passphrase=abc&streamid=x")).toBe(
      true,
    );
    expect(streamAddressFits("srt", "srt://live.example.com:778?streamid=x")).toBe(false);
    expect(streamAddressFits("srt", "https://live.example.com/webRTC/publish")).toBe(false);
    expect(streamAddressFits("rtmps", "not a url")).toBe(false);
  });

  it("knows a phone credential by its shape", () => {
    expect(isPhoneCredential(`phn_${"a".repeat(43)}`)).toBe(true);
    expect(isPhoneCredential(`rec_${"a".repeat(43)}`)).toBe(false);
    expect(isPhoneCredential(`phn_${"a".repeat(42)}`)).toBe(false);
    expect(isPhoneCredential(undefined)).toBe(false);
  });
});

describe("setup", () => {
  it("waits for the first picture, then lets the camera be added, and runs out", () => {
    const until = streamDraftUntil(NOW, 24).toISOString();
    expect(streamSetupState({ draftUntil: until, firstPictureAt: null }, NOW)).toBe("waiting");
    expect(streamSetupState({ draftUntil: until, firstPictureAt: until }, NOW)).toBe("picture");
    expect(streamSetupState({ draftUntil: null, firstPictureAt: null }, NOW)).toBe("added");
    expect(
      streamSetupState({ draftUntil: until, firstPictureAt: null }, NOW + 25 * 3_600_000),
    ).toBe("expired");
  });
});

describe("streamArmAction (the consent gate on a provider input)", () => {
  const idle = { armedEventId: null, disabledAt: null, stopOwed: false };

  it("arms a camera only when the gate arms", () => {
    expect(streamArmAction(idle, armed, NOW, null)).toEqual({ do: "arm", eventId: "evt_a" });
    expect(streamArmAction(idle, missing, NOW, null)).toEqual({ do: "keep" });
    expect(streamArmAction(idle, unknown, NOW, null)).toEqual({ do: "keep" });
    expect(streamArmAction(idle, off, NOW, null)).toEqual({ do: "keep" });
  });

  it("stops at once when a consent goes, when anything is unknown, or when the switches go off", () => {
    const rec = { armedEventId: "evt_a", disabledAt: null, stopOwed: false };
    expect(streamArmAction(rec, armed, NOW, null)).toEqual({ do: "keep" });
    expect(streamArmAction(rec, missing, NOW, null)).toEqual({ do: "stop" });
    expect(streamArmAction(rec, unknown, NOW, null)).toEqual({ do: "stop" });
    expect(streamArmAction(rec, off, NOW, null)).toEqual({ do: "stop" });
  });

  it("stops when the gate arms another session (the next one starts on a later tick)", () => {
    const rec = { armedEventId: "evt_old", disabledAt: null, stopOwed: false };
    expect(streamArmAction(rec, armed, NOW, null)).toEqual({ do: "stop" });
  });

  it("switches a stopped input on again, unrecorded, only after the pause", () => {
    const stopped = {
      armedEventId: null,
      disabledAt: new Date(NOW).toISOString(),
      stopOwed: false,
    };
    expect(streamArmAction(stopped, missing, NOW + 1000, null)).toEqual({ do: "keep" });
    expect(streamArmAction(stopped, missing, NOW + STREAM_RESUME_AFTER_MS, null)).toEqual({
      do: "resume",
    });
    expect(streamArmAction(stopped, armed, NOW + 1000, null)).toEqual({
      do: "arm",
      eventId: "evt_a",
    });
  });

  it("arms a phone only for the session a coach pressed Record for", () => {
    expect(streamArmAction(idle, armed, NOW, { requestedEventId: null })).toEqual({ do: "keep" });
    expect(streamArmAction(idle, armed, NOW, { requestedEventId: "evt_other" })).toEqual({
      do: "keep",
    });
    expect(streamArmAction(idle, armed, NOW, { requestedEventId: "evt_a" })).toEqual({
      do: "arm",
      eventId: "evt_a",
    });
    const rec = { armedEventId: "evt_a", disabledAt: null, stopOwed: false };
    expect(streamArmAction(rec, armed, NOW, { requestedEventId: null })).toEqual({ do: "stop" });
    expect(streamArmAction(rec, missing, NOW, { requestedEventId: "evt_a" })).toEqual({
      do: "stop",
    });
  });

  it("an owed stop goes first, whatever the gate decides (an arm the provider may have taken behind the rows)", () => {
    const owed = { armedEventId: null, disabledAt: null, stopOwed: true };
    for (const d of [armed, missing, unknown, off])
      expect(streamArmAction(owed, d, NOW, null)).toEqual({ do: "stop" });
    expect(streamArmAction(owed, armed, NOW, { requestedEventId: "evt_a" })).toEqual({
      do: "stop",
    });
    const paused = { ...owed, disabledAt: new Date(NOW).toISOString() };
    expect(streamArmAction(paused, missing, NOW + STREAM_RESUME_AFTER_MS, null)).toEqual({
      do: "stop",
    });
    expect(streamArmAction({ ...owed, armedEventId: "evt_a" }, armed, NOW, null)).toEqual({
      do: "stop",
    });
  });
});

describe("phoneRecordState", () => {
  const base = {
    added: true,
    sessionId: "evt_a",
    recordingOn: true,
    requestedEventId: null,
    armedEventId: null,
  };
  it("reads the phone's line under Record", () => {
    expect(phoneRecordState({ ...base, added: false })).toBe("not_added");
    expect(phoneRecordState({ ...base, sessionId: null })).toBe("no_session");
    expect(phoneRecordState({ ...base, recordingOn: false })).toBe("no_session");
    expect(phoneRecordState(base)).toBe("ready");
    expect(phoneRecordState({ ...base, requestedEventId: "evt_a" })).toBe("held");
    expect(phoneRecordState({ ...base, requestedEventId: "evt_a", armedEventId: "evt_a" })).toBe(
      "recording",
    );
  });
});

describe("months and consent lines", () => {
  it("finds the month's start and the reset date", () => {
    expect(new Date(monthStart(NOW)).toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(new Date(nextMonthStart(NOW)).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(new Date(nextMonthStart(Date.parse("2026-12-31T23:00:00Z"))).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });

  it("counts only roster athletes with consent", () => {
    expect(consentLine(["a", "b", "c", "c"], ["a", "c", "z"])).toEqual({
      withConsent: 2,
      athletes: 3,
    });
  });
});
