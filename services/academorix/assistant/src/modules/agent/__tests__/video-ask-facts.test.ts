import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES } from "../functions/names.function";
import {
  VIDEO_ASK_MAX_EVENTS,
  videoAskFacts,
  videoAskInput,
  type VideoAskRead,
} from "../../chat/functions/video-ask-facts.function";

/*
 * "Ask about this match" (`ai.video.ask`): the model's view of a match, pure. Names only with AI
 * consent; everyone else (unconfirmed tracks, opponents) is "a player of ours" / "an opponent"
 * with no shirt number and no stats; no record id; clip ranges in the facts. The gates (flag, US region, AI switch, minors) are proven in video-ask.test.ts (Encore).
 */

const read: VideoAskRead = {
  match: {
    sportKey: "football",
    status: "approved",
    durationS: 600,
    tracks: [
      {
        trackId: "t1",
        side: "ours",
        role: "goalkeeper",
        shirtNumber: 1,
        athleteId: null,
        firstName: null,
      },
      {
        trackId: "t2",
        side: "ours",
        role: "player",
        shirtNumber: 4,
        athleteId: "ath_p3",
        firstName: "Omar",
      },
      {
        trackId: "t3",
        side: "ours",
        role: "player",
        shirtNumber: 6,
        athleteId: "ath_p4",
        firstName: "Sami",
      },
      {
        trackId: "t7",
        side: "theirs",
        role: "player",
        shirtNumber: 9,
        athleteId: null,
        firstName: null,
      },
      {
        trackId: "t9",
        side: "unknown",
        role: "referee",
        shirtNumber: null,
        athleteId: null,
        firstName: null,
      },
    ],
    events: [
      { kind: "pass", tMs: 2_000, trackId: "t2", confidence: 0.91 },
      { kind: "shot", tMs: 300_000, trackId: "t7", confidence: 0.75 },
      { kind: "sprint", tMs: 310_000, trackId: "t2", confidence: 0.88 },
      { kind: "shot", tMs: 600_000, trackId: "t3", confidence: 0.8 },
    ],
    metrics: [
      { trackId: "t2", metric: "distance_m", value: 1234.567, confidence: 0.9 },
      { trackId: "t3", metric: "distance_m", value: 999, confidence: 0.9 },
      { trackId: "t7", metric: "sprints", value: 3, confidence: 0.8 },
      // An unconfirmed track of ours (a child whose guardian may have said no) and the opponent
      // both have numbers measured: neither may reach the model (C9, DPIA §6).
      { trackId: "t1", metric: "distance_m", value: 4321, confidence: 0.9 },
      { trackId: "t1", metric: "sprints", value: 7, confidence: 0.9 },
    ],
    eventsLeftOut: 0,
  },
};

const facts = (allowed: string[], input = {}) =>
  videoAskFacts(read, new Set(allowed), input).facts as {
    events: {
      kind: string;
      at: string;
      clip: string;
      player: string | null;
      side: string | null;
    }[];
    players: { player: string; side: string; stats: Record<string, { value: number }> }[];
    playersWithoutAiConsent: number;
    eventsMatching: number;
  };

describe("videoAskFacts", () => {
  it("names a confirmed player only with AI consent; nobody else has a number or stats", () => {
    const f = facts(["ath_p3"]);
    expect(f.events.map((e) => e.player)).toEqual([
      "Omar",
      "an opponent",
      "Omar",
      "a player of ours",
    ]);
    expect(JSON.stringify(f)).not.toContain("Sami");
    expect(JSON.stringify(f)).not.toMatch(/ath_|t\d/);
    expect(f.playersWithoutAiConsent).toBe(1);
    expect(f.players.map((p) => p.player)).toEqual(["Omar"]);
    expect(f.players[0]!.stats.distance_m!.value).toBe(1234.57);
  });

  it("an unconfirmed track and an opponent: no shirt number, no stats, even when measured", () => {
    for (const allowed of [[], ["ath_p3"], ["ath_p3", "ath_p4"]]) {
      const f = facts(allowed);
      const text = JSON.stringify(f);
      expect(text).not.toMatch(/#\d/);
      expect(text).not.toContain("opponent)");
      // t1's 4321 m / 7 sprints and t7's 3 sprints are never in the facts.
      expect(text).not.toContain("4321");
      expect(f.players.every((p) => p.side === "ours" && !p.player.includes("player of"))).toBe(
        true,
      );
      expect(f.players.map((p) => Object.keys(p.stats).includes("sprints"))).not.toContain(true);
    }
    // Asking by the number of an unnamed track finds nothing (ours or theirs).
    expect(facts([], { shirtNumber: 1 }).eventsMatching).toBe(0);
    expect(facts([], { shirtNumber: 9 }).eventsMatching).toBe(0);
    expect(facts(["ath_p3"], { shirtNumber: 9, side: "theirs" }).players).toEqual([]);
  });

  it("each event carries its clip range, 5 s either side inside the video", () => {
    const f = facts([]);
    expect(f.events[0]).toMatchObject({ kind: "pass", at: "00:02", clip: "00:00–00:07" });
    expect(f.events[1]).toMatchObject({ at: "05:00", clip: "04:55–05:05" });
  });

  it("filters by kind, side, shirt number and minutes", () => {
    expect(facts([], { kinds: ["shot"] }).events.map((e) => e.at)).toEqual(["05:00", "10:00"]);
    expect(facts([], { side: "theirs" }).events.map((e) => e.player)).toEqual(["an opponent"]);
    expect(facts(["ath_p3"], { shirtNumber: 4 }).events.map((e) => e.kind)).toEqual([
      "pass",
      "sprint",
    ]);
    // A player without AI consent can't be found by their number either.
    expect(facts([], { shirtNumber: 6 }).eventsMatching).toBe(0);
    expect(facts([], { fromMinute: 5, toMinute: 6 }).events.map((e) => e.at)).toEqual([
      "05:00",
      "05:10",
    ]);
  });

  it("caps the events read and says when the match is not analysed", () => {
    const many: VideoAskRead = {
      match: {
        ...read.match!,
        events: Array.from({ length: 200 }, (_, i) => ({
          kind: "pass",
          tMs: i * 1000,
          trackId: "t2",
          confidence: 0.9,
        })),
      },
    };
    const f = videoAskFacts(many, new Set(), {}).facts as {
      eventsShown: number;
      eventsMatching: number;
    };
    expect([f.eventsShown, f.eventsMatching]).toEqual([VIDEO_ASK_MAX_EVENTS, 200]);
    expect(videoAskFacts({ match: null }, new Set(), {}).facts).toEqual({ analysed: false });
  });

  it("the input names the match by handle only, and the tool is in the closed list", () => {
    expect(videoAskInput.safeParse({ match: "r1" }).success).toBe(true);
    expect(videoAskInput.safeParse({ match: "fxt_abc" }).success).toBe(false);
    expect(videoAskInput.safeParse({ match: "r1", fixtureId: "fxt_abc" }).success).toBe(false);
    expect(AGENT_TOOL_NAMES).toContain("video_match_events");
  });
});
