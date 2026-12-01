import { describe, expect, it } from "vitest";

import { recordingGate } from "../facilities/cameras";
import {
  isLiveTicket,
  isLiveViewIngest,
  isVenueLiveUrl,
  isVenueNetworkHost,
  LIVE_VIEW_GRANT_MS,
  LIVE_VIEW_INGEST,
  liveIngestUrlFits,
  liveTicketUsable,
  liveViewDecision,
  liveViewGrantUntil,
  liveViewWays,
  type LiveViewFacts,
} from "../facilities/live-view";

const NOW = Date.parse("2026-11-29T15:00:00.000Z");
const END = "2026-11-29T16:00:00.000Z";

const armed = recordingGate({
  switchesOn: true,
  sessionId: "evt_1",
  recordingOn: true,
  checkedIn: ["ath_a", "ath_b"],
  consented: ["ath_a", "ath_b"],
});

const facts: LiveViewFacts = {
  switchesOn: true,
  session: { id: "evt_1", end: END },
  recordingOn: true,
  cameraOnline: true,
  gate: armed,
  ways: ["venue", "remote"],
};

describe("liveViewDecision (coach live view, ACA-2833)", () => {
  it("opens while the session is armed, for two minutes, venue way first", () => {
    expect(liveViewDecision(facts, NOW)).toEqual({
      open: true,
      sessionId: "evt_1",
      validUntil: new Date(NOW + LIVE_VIEW_GRANT_MS).toISOString(),
      ways: ["venue", "remote"],
    });
  });

  it("a grant never outlives the session", () => {
    const end = new Date(NOW + 30_000).toISOString();
    const d = liveViewDecision({ ...facts, session: { id: "evt_1", end } }, NOW);
    expect(d).toMatchObject({ open: true, validUntil: end });
    expect(liveViewGrantUntil(end, NOW)).toBe(end);
  });

  it("consent gate: one checked-in athlete without a filming consent holds the live view", () => {
    const gate = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: ["ath_a", "ath_b"],
      consented: ["ath_a"],
    });
    expect(liveViewDecision({ ...facts, gate }, NOW)).toEqual({
      open: false,
      hold: "consent_missing",
    });
  });

  it("nobody checked in, or attendance / consent unread, holds (unknown is never yes)", () => {
    const nobody = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: [],
      consented: [],
    });
    expect(liveViewDecision({ ...facts, gate: nobody }, NOW)).toEqual({
      open: false,
      hold: "nobody_checked_in",
    });
    const unread = recordingGate({
      switchesOn: true,
      sessionId: "evt_1",
      recordingOn: true,
      checkedIn: null,
      consented: null,
    });
    expect(liveViewDecision({ ...facts, gate: unread }, NOW)).toEqual({
      open: false,
      hold: "unknown",
    });
    expect(liveViewDecision({ ...facts, gate: null }, NOW)).toEqual({
      open: false,
      hold: "unknown",
    });
  });

  it("a gate decided for another session never opens this one", () => {
    const other = recordingGate({
      switchesOn: true,
      sessionId: "evt_2",
      recordingOn: true,
      checkedIn: ["ath_a"],
      consented: ["ath_a"],
    });
    expect(liveViewDecision({ ...facts, gate: other }, NOW)).toEqual({
      open: false,
      hold: "unknown",
    });
  });

  it("holds in a fixed order: switches, session, recording switch, camera, gate, ways", () => {
    expect(liveViewDecision({ ...facts, switchesOn: false, session: null }, NOW)).toEqual({
      open: false,
      hold: "switched_off",
    });
    expect(liveViewDecision({ ...facts, session: null, recordingOn: false }, NOW)).toEqual({
      open: false,
      hold: "no_session",
    });
    expect(
      liveViewDecision({ ...facts, session: { id: "evt_1", end: "2026-11-29T14:59:00Z" } }, NOW),
    ).toEqual({ open: false, hold: "no_session" });
    expect(liveViewDecision({ ...facts, recordingOn: false, cameraOnline: false }, NOW)).toEqual({
      open: false,
      hold: "recording_off",
    });
    expect(liveViewDecision({ ...facts, cameraOnline: false, gate: null }, NOW)).toEqual({
      open: false,
      hold: "camera_offline",
    });
    expect(liveViewDecision({ ...facts, ways: [] }, NOW)).toEqual({ open: false, hold: "no_way" });
  });
});

describe("liveViewWays", () => {
  it("venue first, then remote; both need a recorder that reports", () => {
    expect(
      liveViewWays({
        recorderOnline: true,
        venueUrl: "https://192.168.1.20:8443/live",
        remote: true,
      }),
    ).toEqual(["venue", "remote"]);
    expect(liveViewWays({ recorderOnline: true, venueUrl: null, remote: true })).toEqual([
      "remote",
    ]);
    expect(
      liveViewWays({ recorderOnline: false, venueUrl: "https://10.0.0.5/live", remote: true }),
    ).toEqual([]);
  });

  it("a public or plain-http venue address is never offered (the live view is never public)", () => {
    expect(
      liveViewWays({ recorderOnline: true, venueUrl: "https://8.8.8.8/live", remote: false }),
    ).toEqual([]);
    expect(
      liveViewWays({ recorderOnline: true, venueUrl: "http://192.168.1.20/live", remote: false }),
    ).toEqual([]);
  });
});

describe("venue addresses", () => {
  it("accepts https on a private address or a .local name only", () => {
    for (const ok of [
      "https://10.1.2.3/live",
      "https://172.16.0.9:8443/live",
      "https://172.31.255.1/live",
      "https://192.168.0.10/live",
      "https://recorder-1.local/live",
    ])
      expect([ok, isVenueLiveUrl(ok)]).toEqual([ok, true]);
    for (const bad of [
      "https://172.32.0.1/live",
      "https://11.0.0.1/live",
      "https://example.com/live",
      "https://user:pw@192.168.0.10/live",
      "https://192.168.0.10/live?x=1",
      "https://192.168.0.10/live#a",
      "https://300.1.1.1/live",
      "wss://192.168.0.10/live",
      "not a url",
      42,
    ])
      expect([bad, isVenueLiveUrl(bad)]).toEqual([bad, false]);
    expect(isVenueNetworkHost("Box.LOCAL")).toBe(true);
    expect(isVenueNetworkHost("-bad.local")).toBe(false);
  });
});

describe("ingest (ADR 0034 section 7, CD-21): SRT or RTMPS, never WHIP", () => {
  it("lists only srt and rtmps, and refuses whip and anything else", () => {
    expect([...LIVE_VIEW_INGEST]).toEqual(["srt", "rtmps"]);
    expect(isLiveViewIngest("srt")).toBe(true);
    expect(isLiveViewIngest("rtmps")).toBe(true);
    for (const p of ["whip", "webrtc", "rtmp", "hls", "", null])
      expect(isLiveViewIngest(p)).toBe(false);
  });

  it("an ingest address must match its protocol (a WHIP https address is never an SRT feed)", () => {
    expect(liveIngestUrlFits("srt", "srt://live.example:778?streamid=abc")).toBe(true);
    expect(liveIngestUrlFits("rtmps", "rtmps://live.example:443/live/")).toBe(true);
    expect(liveIngestUrlFits("srt", "https://customer-x.example/abc/webRTC/publish")).toBe(false);
    expect(liveIngestUrlFits("rtmps", "rtmp://live.example/live/")).toBe(false);
    expect(liveIngestUrlFits("srt", 7)).toBe(false);
  });
});

describe("venue tickets", () => {
  it("has a fixed shape", () => {
    expect(isLiveTicket(`lvt_${"A".repeat(43)}`)).toBe(true);
    expect(isLiveTicket(`lvt_${"A".repeat(42)}`)).toBe(false);
    expect(isLiveTicket("rec_x")).toBe(false);
  });

  it("opens one connection, inside its minute and the grant, and never after the view ended", () => {
    const t = {
      expiresAt: new Date(NOW + 60_000).toISOString(),
      usedAt: null,
      viewValidUntil: new Date(NOW + 120_000).toISOString(),
      viewEnded: false,
    };
    expect(liveTicketUsable(t, NOW)).toBe(true);
    expect(liveTicketUsable({ ...t, usedAt: new Date(NOW).toISOString() }, NOW)).toBe(false);
    expect(liveTicketUsable(t, NOW + 60_000)).toBe(false);
    expect(liveTicketUsable({ ...t, viewEnded: true }, NOW)).toBe(false);
    expect(
      liveTicketUsable(
        { ...t, viewValidUntil: new Date(NOW + 10_000).toISOString() },
        NOW + 20_000,
      ),
    ).toBe(false);
  });
});
