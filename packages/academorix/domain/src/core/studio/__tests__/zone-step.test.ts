import { describe, expect, it } from "vitest";

import {
  emptyBoardContent,
  repairZoneAssignments,
  parseBoardContent,
  safeParseBoardContent,
  STEP_CUE_MAX,
  ZONE_INSTRUCTION_MAX,
  type BoardContent,
  type BoardToken,
  type BoardZone,
} from "../schema";

/*
 * StudioZoneAssign and StudioStepStart: a zone carries an instruction for the whole team or for
 * chosen players; a step names who starts with the ball and the coach's cue; the board says
 * whether cues show as captions. All optional, so every stored board still parses.
 */

const token = (id: string, kind: BoardToken["kind"]): BoardToken => ({
  id,
  layerId: "players",
  kind,
  athleteId: null,
  label: id.toUpperCase(),
  number: null,
  role: null,
  slotId: null,
  x: 10,
  y: 10,
  note: null,
});

const zone = (over: Partial<BoardZone> = {}): BoardZone => ({
  id: "z1",
  layerId: "zones",
  shape: "rect",
  x: 5,
  y: 5,
  w: 20,
  h: 10,
  tone: "warning",
  label: "Cover lane",
  ...over,
});

function board(over: Partial<BoardContent> = {}): BoardContent {
  return {
    ...emptyBoardContent("field", "football-11"),
    tokens: [
      token("p1", "player"),
      token("p2", "player"),
      token("o1", "opponent"),
      token("b1", "ball"),
    ],
    ...over,
  };
}

const frame = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  durationMs: 4000,
  positions: {},
  label: "Press the pass",
  ...over,
});

const issue = (b: unknown) => {
  const r = safeParseBoardContent(b);
  return r.ok ? null : r.error.message;
};

describe("zone instruction and audience", () => {
  it("keeps an instruction for chosen players through a parse", () => {
    const b = parseBoardContent(
      board({
        zones: [
          zone({
            instruction: "Stay goal side and cut the inside pass.",
            audience: "players",
            players: ["p1", "p2"],
          }),
        ],
      }),
    );
    expect(b.zones[0]).toMatchObject({
      instruction: "Stay goal side and cut the inside pass.",
      audience: "players",
      players: ["p1", "p2"],
    });
  });

  it("parses a zone saved before instructions existed, and one for the whole team", () => {
    expect(issue(board({ zones: [zone()] }))).toBeNull();
    expect(issue(board({ zones: [zone({ instruction: "Hold", audience: "team" })] }))).toBeNull();
  });

  it(`caps the instruction at ${ZONE_INSTRUCTION_MAX} characters`, () => {
    expect(
      issue(board({ zones: [zone({ instruction: "x".repeat(ZONE_INSTRUCTION_MAX) })] })),
    ).toBeNull();
    expect(
      issue(board({ zones: [zone({ instruction: "x".repeat(ZONE_INSTRUCTION_MAX + 1) })] })),
    ).not.toBeNull();
  });

  it("names players only for a chosen-players zone, and never an empty choice", () => {
    expect(issue(board({ zones: [zone({ audience: "players", players: [] })] }))).toMatch(
      /chosen players/,
    );
    expect(issue(board({ zones: [zone({ audience: "team", players: ["p1"] })] }))).toMatch(
      /chosen players/,
    );
    expect(issue(board({ zones: [zone({ players: ["p1"] })] }))).toMatch(/chosen players/);
  });

  it("refuses an opponent or the ball as a zone's player", () => {
    expect(issue(board({ zones: [zone({ audience: "players", players: ["o1"] })] }))).toMatch(
      /our players/,
    );
    expect(issue(board({ zones: [zone({ audience: "players", players: ["b1"] })] }))).toMatch(
      /our players/,
    );
  });

  it("still saves when a chosen player was taken off the board", () => {
    expect(
      issue(board({ zones: [zone({ audience: "players", players: ["p1", "gone"] })] })),
    ).toBeNull();
  });
});

describe("step starter and cue", () => {
  it("keeps who starts with the ball and the cue", () => {
    const b = parseBoardContent(
      board({
        frames: [frame({ starterTokenId: "o1", cue: "Now. Press in pairs, show her outside." })],
      }),
    );
    expect(b.frames[0]).toMatchObject({
      starterTokenId: "o1",
      cue: "Now. Press in pairs, show her outside.",
    });
  });

  it("allows a loose ball, a step without a cue, and a starter taken off since", () => {
    expect(issue(board({ frames: [frame({ starterTokenId: null, cue: null })] }))).toBeNull();
    expect(issue(board({ frames: [frame()] }))).toBeNull();
    expect(issue(board({ frames: [frame({ starterTokenId: "gone" })] }))).toBeNull();
  });

  it(`caps the cue at ${STEP_CUE_MAX} characters`, () => {
    expect(issue(board({ frames: [frame({ cue: "x".repeat(STEP_CUE_MAX) })] }))).toBeNull();
    expect(issue(board({ frames: [frame({ cue: "x".repeat(STEP_CUE_MAX + 1) })] }))).not.toBeNull();
  });

  it("never starts a step with the ball at the ball or a coach", () => {
    expect(issue(board({ frames: [frame({ starterTokenId: "b1" })] }))).toMatch(/ball at a ball/);
    expect(
      issue(
        board({
          tokens: [token("p1", "player"), token("c1", "coach")],
          frames: [frame({ starterTokenId: "c1" })],
        }),
      ),
    ).toMatch(/ball at a coach/);
  });
});

describe("cues on playback", () => {
  it("is a board setting that survives a parse (absent on older boards)", () => {
    expect(parseBoardContent(board({ showCues: false })).showCues).toBe(false);
    expect(parseBoardContent(board()).showCues).toBeUndefined();
  });
});

describe("repairing a merged Live Board", () => {
  it("brings zone players and step starters back to a board that saves", () => {
    const merged = board({
      zones: [
        zone({ id: "z1", audience: "players", players: ["o1"], instruction: "Cut the pass" }),
        zone({ id: "z2", audience: "team", players: ["p1"] }),
        zone({ id: "z3", audience: "players", players: ["p1", "b1", "gone"] }),
      ],
      frames: [frame({ id: "f1", starterTokenId: "b1", cue: "Go" }), frame({ id: "f2" })],
    });
    expect(issue(merged)).not.toBeNull();
    const fixed = repairZoneAssignments(merged);
    expect(issue(fixed)).toBeNull();
    expect(fixed.zones.map((z) => [z.id, z.audience, z.players, z.instruction])).toEqual([
      ["z1", undefined, undefined, "Cut the pass"],
      ["z2", "team", undefined, undefined],
      ["z3", "players", ["p1", "gone"], undefined],
    ]);
    expect(fixed.frames.map((f) => [f.starterTokenId, f.cue])).toEqual([
      [null, "Go"],
      [undefined, undefined],
    ]);
  });

  it("leaves a board that already saves as it is", () => {
    const ok = parseBoardContent(
      board({ zones: [zone({ audience: "players", players: ["p1"] })], frames: [frame()] }),
    );
    expect(repairZoneAssignments(ok)).toEqual(ok);
  });
});
