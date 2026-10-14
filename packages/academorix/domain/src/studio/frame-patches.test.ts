import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type BoardContent,
  BoardContentSchema,
  emptyBoardContent,
  FramePatchSchema,
  parseBoardContent,
} from "./schema";
import { applyCommand, createHistory, execute, undo } from "./commands";
import { EASINGS, patchesAt, resolvePatches } from "./playback";

const token = (
  id: string,
  x: number,
  y: number,
  extra: Partial<BoardContent["tokens"][number]> = {},
) => ({
  id,
  layerId: "players",
  kind: "player" as const,
  athleteId: null,
  label: id,
  number: null,
  role: null,
  slotId: null,
  x,
  y,
  note: null,
  ...extra,
});

const zone = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<BoardContent["zones"][number]> = {},
) => ({
  id,
  layerId: "zones",
  shape: "rect" as const,
  x,
  y,
  w,
  h,
  tone: "accent" as const,
  label: null,
  ...extra,
});

const note = (
  id: string,
  x: number,
  y: number,
  text: string,
  extra: Partial<BoardContent["notes"][number]> = {},
) => ({
  id,
  layerId: "notes",
  x,
  y,
  text,
  ...extra,
});

const arrow = (
  id: string,
  appearsAt: number,
  extra: Partial<BoardContent["arrows"][number]> = {},
) => ({
  id,
  layerId: "drawing",
  type: "pass" as const,
  points: [0, 0, 10, 0],
  fromTokenId: null,
  toTokenId: null,
  appearsAt,
  label: null,
  ...extra,
});

const board = (patch: Partial<BoardContent> = {}): BoardContent => ({
  ...emptyBoardContent("field", "football-11"),
  ...patch,
});

describe("frame patches schema", () => {
  it("accepts frames without patches", () => {
    const b = board({
      tokens: [token("t1", 0, 0)],
      zones: [zone("z1", 5, 5, 20, 20)],
      frames: [{ id: "f1", durationMs: 1000, positions: {}, label: null }],
    });
    const res = BoardContentSchema.safeParse(b);
    expect(res.success).toBe(true);
  });

  it("accepts frames with patches", () => {
    const b = board({
      tokens: [token("t1", 0, 0)],
      zones: [zone("z1", 5, 5, 20, 20)],
      notes: [note("n1", 10, 10, "Test")],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: {
            z1: { visible: false, w: 30 },
            n1: { text: "Changed" },
            t1: { visible: false },
          },
          label: null,
        },
      ],
    });
    const res = BoardContentSchema.safeParse(b);
    expect(res.success).toBe(true);
  });

  it("rejects a patch on a missing element id", () => {
    const b = board({
      tokens: [token("t1", 0, 0)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { missing: { visible: false } },
          label: null,
        },
      ],
    });
    const res = BoardContentSchema.safeParse(b);
    expect(res.success).toBe(false);
    if (!res.success) {
      const msg = res.error.issues[0]?.message ?? "";
      expect(msg).toContain("patches a missing element");
    }
  });

  it("rejects a patch on an arrow id", () => {
    const b = board({
      arrows: [arrow("a1", 0)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { a1: { visible: false } },
          label: null,
        },
      ],
    });
    const res = BoardContentSchema.safeParse(b);
    expect(res.success).toBe(false);
    if (!res.success) {
      const msg = res.error.issues[0]?.message ?? "";
      expect(msg).toContain("patches a missing element");
    }
  });

  it("parseBoardContent of a pre-existing board without patches is unchanged", () => {
    const input = {
      schemaVersion: 1,
      mode: "field",
      surfaceId: "football-11",
      formationId: null,
      layers: [{ id: "players", name: "Players", visible: true, locked: false }],
      tokens: [
        {
          id: "t1",
          layerId: "players",
          kind: "player",
          athleteId: null,
          label: "t1",
          number: null,
          role: null,
          slotId: null,
          x: 0,
          y: 0,
          note: null,
        },
      ],
      arrows: [],
      zones: [],
      equipment: [],
      notes: [],
      frames: [{ id: "f1", durationMs: 1000, positions: {}, label: null }],
      swim: null,
      sequence: null,
    };
    const parsed = parseBoardContent(input);
    expect(parsed.frames[0]?.patches).toBeUndefined();
  });

  it("FramePatchSchema validates correctly", () => {
    expect(FramePatchSchema.safeParse({ visible: true }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ x: 10, y: 20 }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ w: 30, h: 40 }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ text: "Note" }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ label: "Label" }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ label: null }).success).toBe(true);
    expect(FramePatchSchema.safeParse({ w: -5 }).success).toBe(false);
    expect(FramePatchSchema.safeParse({ text: "" }).success).toBe(false);
  });
});

describe("resolvePatches", () => {
  it("returns empty map for board with no patches", () => {
    const b = board({
      tokens: [token("t1", 0, 0)],
      frames: [{ id: "f1", durationMs: 1000, positions: {}, label: null }],
    });
    const keys = resolvePatches(b);
    expect(keys).toHaveLength(2);
    expect(keys[0]!.size).toBe(0);
    expect(keys[1]!.size).toBe(0);
  });

  it("merges patches cumulatively and field by field", () => {
    const b = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { visible: false, w: 20 } },
          label: null,
        },
        {
          id: "f2",
          durationMs: 1000,
          positions: {},
          patches: { z1: { h: 30, label: "Zone" } },
          label: null,
        },
      ],
    });
    const keys = resolvePatches(b);
    expect(keys).toHaveLength(3);
    expect(keys[0]!.size).toBe(0);
    expect(keys[1]!.get("z1")).toEqual({ visible: false, w: 20 });
    expect(keys[2]!.get("z1")).toEqual({ visible: false, w: 20, h: 30, label: "Zone" });
  });
});

describe("patchesAt", () => {
  it("returns empty map for board with no patches", () => {
    const b = board({
      tokens: [token("t1", 0, 0)],
      frames: [],
    });
    const patches = patchesAt(b, 0, EASINGS.linear);
    expect(patches.size).toBe(0);
  });

  it("at t=0 returns base-derived values", () => {
    const b = board({
      zones: [zone("z1", 10, 10, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { w: 20 } },
          label: null,
        },
      ],
    });
    const patches = patchesAt(b, 0, EASINGS.linear);
    // At t=0, interpolated from base w=10 to patched w=20 with progress 0 = 10
    expect(patches.get("z1")?.w).toBe(10);
  });

  it("halfway through a 1000ms step a zone width patched 10 -> 20 is 15 with linear easing", () => {
    const b = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { w: 20 } },
          label: null,
        },
      ],
    });
    const patches = patchesAt(b, 500, EASINGS.linear);
    expect(patches.get("z1")?.w).toBe(15);
  });

  it("visible flips to false only once the keyframe is reached", () => {
    const b = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { visible: false } },
          label: null,
        },
      ],
    });
    const before = patchesAt(b, 999, EASINGS.linear);
    const at = patchesAt(b, 1000, EASINGS.linear);
    expect(before.get("z1")?.visible).toBeUndefined();
    expect(at.get("z1")?.visible).toBe(false);
  });

  it("text changes only once the keyframe is reached", () => {
    const b = board({
      notes: [note("n1", 0, 0, "Original")],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { n1: { text: "Changed" } },
          label: null,
        },
      ],
    });
    const before = patchesAt(b, 999, EASINGS.linear);
    const at = patchesAt(b, 1000, EASINGS.linear);
    expect(before.get("n1")?.text).toBeUndefined();
    expect(at.get("n1")?.text).toBe("Changed");
  });

  it("at end clamps to the last keyframe", () => {
    const b = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { w: 20 } },
          label: null,
        },
      ],
    });
    const patches = patchesAt(b, 99_999, EASINGS.linear);
    expect(patches.get("z1")?.w).toBe(20);
  });
});

describe("frame_patch command", () => {
  it("applies and its inverse restores", () => {
    const start = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [{ id: "f1", durationMs: 1000, positions: {}, label: null }],
    });
    const h = createHistory(start);
    const h2 = execute(h, {
      type: "frame_patch",
      frameId: "f1",
      patches: { z1: { visible: false, w: 20 } },
    });
    expect(h2.present.frames[0]?.patches?.z1).toEqual({ visible: false, w: 20 });
    const h3 = undo(h2);
    expect(h3.present).toEqual(start);
  });

  it("clearing with null stores no {}", () => {
    const start = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { visible: false } },
          label: null,
        },
      ],
    });
    const h = createHistory(start);
    const h2 = execute(h, {
      type: "frame_patch",
      frameId: "f1",
      patches: { z1: null },
    });
    expect(h2.present.frames[0]?.patches).toBeUndefined();
  });

  it("ignore unknown frame returns unchanged board", () => {
    const start = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      frames: [],
    });
    const { content, inverse } = applyCommand(start, {
      type: "frame_patch",
      frameId: "missing",
      patches: { z1: { visible: false } },
    });
    expect(content).toEqual(start);
    expect(inverse).toEqual({ type: "replace", content: start });
  });
});

describe("remove of patched element", () => {
  it("removes element and strips it from every frame's patches, undo restores exact board", () => {
    const start = board({
      zones: [zone("z1", 0, 0, 10, 10)],
      notes: [note("n1", 5, 5, "Note")],
      frames: [
        {
          id: "f1",
          durationMs: 1000,
          positions: {},
          patches: { z1: { visible: false }, n1: { text: "Changed" } },
          label: null,
        },
        {
          id: "f2",
          durationMs: 1000,
          positions: {},
          patches: { z1: { w: 20 } },
          label: null,
        },
      ],
    });
    const h = createHistory(start);
    const h2 = execute(h, { type: "remove", ids: ["z1"] });
    expect(h2.present.zones).toHaveLength(0);
    expect(h2.present.frames[0]?.patches).toEqual({ n1: { text: "Changed" } });
    expect(h2.present.frames[1]?.patches).toBeUndefined();
    const h3 = undo(h2);
    expect(h3.present).toEqual(start);
  });
});
