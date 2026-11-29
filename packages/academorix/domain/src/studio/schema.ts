/**
 * The Coach Studio board — versioned JSON, validated with zod at every boundary (API
 * write, import, local draft restore). Coordinates are metres on the board's surface
 * (see `surfaces.ts`). A board is one of three modes, chosen by the sport registry:
 * a field (tactics / drill diagram), a swim set builder, or a technique sequence.
 *
 * Versioning: `schemaVersion` is bumped on any breaking change and `parseBoardContent`
 * migrates older documents forward before validating, so stored boards never break. Additive
 * fields are optional instead (zone instruction / audience, step starter / cue, `showCues`).
 */
import { z } from "../core/zod";

import { isId, type Id, type IdKind } from "../core/ids";
import { isSurfaceId, type SurfaceId } from "./surfaces";
import { SwimPlanSchema } from "./swim";
import { TechniqueSequenceSchema } from "./techniques";

export const BOARD_SCHEMA_VERSION = 1 as const;

export const zId = <K extends IdKind>(kind: K) =>
  z.custom<Id<K>>((v) => typeof v === "string" && isId(kind, v), {
    message: `Expected a ${kind} id`,
  });

const coord = z.number().check(z.gte(-500), z.lte(500));
const elementId = z.string().check(z.minLength(1), z.maxLength(40));

export const TOKEN_KINDS = ["player", "opponent", "coach", "ball"] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

export const ARROW_TYPES = ["pass", "run", "dribble", "shot"] as const;
export type ArrowType = (typeof ARROW_TYPES)[number];

export const ARROW_STYLES = ["arrow", "line", "freehand"] as const;
export type ArrowStyle = (typeof ARROW_STYLES)[number];

export const EQUIPMENT_KINDS = [
  "cone",
  "disc",
  "pole",
  "mannequin",
  "goal",
  "mini_goal",
  "ladder",
  "hurdle",
  "ball",
] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

export const EQUIPMENT_LABEL: Readonly<Record<EquipmentKind, string>> = {
  cone: "Cone",
  disc: "Disc marker",
  pole: "Pole",
  mannequin: "Mannequin",
  goal: "Goal",
  mini_goal: "Mini goal",
  ladder: "Agility ladder",
  hurdle: "Hurdle",
  ball: "Ball",
};

export const ARROW_LABEL: Readonly<Record<ArrowType, string>> = {
  pass: "Pass",
  run: "Run",
  dribble: "Dribble",
  shot: "Shot",
};

export const NOTE_STYLES = ["text", "marker"] as const;
export type NoteStyle = (typeof NOTE_STYLES)[number];

/** A zone's instruction and a step's cue, in characters (StudioZoneAssign, StudioStepStart). */
export const ZONE_INSTRUCTION_MAX = 120;
export const STEP_CUE_MAX = 80;
export const ZONE_AUDIENCES = ["team", "players"] as const;

export const BOARD_MODES = ["field", "sets", "sequence"] as const;
export type BoardMode = (typeof BOARD_MODES)[number];

export const LayerSchema = z.object({
  id: elementId,
  name: z.string().check(z.minLength(1), z.maxLength(40)),
  visible: z.boolean(),
  locked: z.boolean(),
});

export const TokenSchema = z.object({
  id: elementId,
  layerId: elementId,
  kind: z.enum(TOKEN_KINDS),
  /** A real squad member, or null for a generic token. */
  athleteId: z.nullable(zId("athlete")),
  label: z.string().check(z.maxLength(24)),
  number: z.nullable(z.number().check(z.int(), z.gte(0), z.lte(99))),
  /** Position code ("CB", "PG"). */
  role: z.nullable(z.string().check(z.maxLength(12))),
  /** The formation slot this token fills, if any. */
  slotId: z.nullable(z.string().check(z.maxLength(20))),
  x: coord,
  y: coord,
  /** Instructions for this player — what the athlete sees in "My role". */
  note: z.nullable(z.string().check(z.maxLength(500))),
});

export const ArrowSchema = z.object({
  id: elementId,
  layerId: elementId,
  type: z.enum(ARROW_TYPES),
  /** Flat [x0, y0, x1, y1, …] — two points or more (a curved run has a control point). */
  points: z.array(coord).check(
    z.minLength(4),
    z.maxLength(40),
    z.refine((p) => p.length % 2 === 0, "Arrow points come in x,y pairs"),
  ),
  fromTokenId: z.nullable(elementId),
  toTokenId: z.nullable(elementId),
  /** Keyframe index this arrow appears at during playback (0 = always). */
  appearsAt: z.number().check(z.int(), z.gte(0), z.lte(50)),
  label: z.nullable(z.string().check(z.maxLength(40))),
  style: z.optional(z.enum(ARROW_STYLES)),
});

export const ZoneSchema = z.object({
  id: elementId,
  layerId: elementId,
  shape: z.enum(["rect", "ellipse"]),
  x: coord,
  y: coord,
  w: z.number().check(z.positive(), z.lte(500)),
  h: z.number().check(z.positive(), z.lte(500)),
  /** A palette key, not a raw colour — themes decide the paint. */
  tone: z.enum(["accent", "danger", "warning", "info", "neutral"]),
  label: z.nullable(z.string().check(z.maxLength(40))),
  /** What to do in the zone (StudioZoneAssign): shown in My role and on playback. */
  instruction: z.optional(z.nullable(z.string().check(z.maxLength(ZONE_INSTRUCTION_MAX)))),
  /** Who the instruction is for: the whole team (absent) or the chosen `players`. */
  audience: z.optional(z.enum(ZONE_AUDIENCES)),
  /** Player token ids on this board when `audience` is "players" (a removed one is ignored). */
  players: z.optional(z.array(elementId).check(z.maxLength(30))),
});

/**
 * A Studio prop (row 12.25) placed as a piece of equipment: the prop's id and name plus the
 * file id of its reference image (a platform/files slot, signed per viewer — never a URL).
 * Optional, so boards saved before props still parse; a reader that can't sign the image
 * (the mobile board, an export, a shared athlete view) draws the equipment `kind` instead.
 */
export const BoardPropRefSchema = z.object({
  id: z.string().check(z.regex(/^prp_[A-Za-z0-9]{1,40}$/)),
  name: z.string().check(z.minLength(1), z.maxLength(60)),
  imageFileId: z.string().check(z.regex(/^fil_[A-Za-z0-9]{1,40}$/)),
});

export const EquipmentSchema = z.object({
  id: elementId,
  layerId: elementId,
  kind: z.enum(EQUIPMENT_KINDS),
  x: coord,
  y: coord,
  rotation: z.number().check(z.gte(-360), z.lte(360)),
  prop: z.optional(BoardPropRefSchema),
});

export const NoteSchema = z.object({
  id: elementId,
  layerId: elementId,
  x: coord,
  y: coord,
  text: z.string().check(z.minLength(1), z.maxLength(280)),
  style: z.optional(z.enum(NOTE_STYLES)),
  /**
   * Staff only (StudioComments "staff-only note"): kept out of every athlete and guardian view
   * of a shared board (`athleteBoardView`). Absent = shown with the board.
   */
  staffOnly: z.optional(z.boolean()),
});

export const PointSchema = z.object({ x: coord, y: coord });

/**
 * Per-element patches (visibility, zone size/label, note text/position) that apply
 * from a keyframe onward. Inapplicable fields are ignored by resolvers, not rejected.
 */
export const FramePatchSchema = z.object({
  visible: z.optional(z.boolean()),
  x: z.optional(coord),
  y: z.optional(coord),
  w: z.optional(z.number().check(z.positive(), z.lte(500))),
  h: z.optional(z.number().check(z.positive(), z.lte(500))),
  text: z.optional(z.string().check(z.minLength(1), z.maxLength(280))),
  label: z.optional(z.nullable(z.string().check(z.maxLength(40)))),
});
export type ElementPatch = z.output<typeof FramePatchSchema>;

/** A keyframe: where movable elements are at the end of this step. Missing = unchanged. */
export const FrameSchema = z.object({
  id: elementId,
  /** Transition time from the previous keyframe, ms. */
  durationMs: z.number().check(z.int(), z.gte(100), z.lte(20_000)),
  positions: z.record(z.string(), PointSchema),
  /** Per-element patches (visibility, zone size/label, note text/position). */
  patches: z.optional(z.record(z.string(), FramePatchSchema)),
  label: z.nullable(z.string().check(z.maxLength(40))),
  /** Who has the ball as the step starts (a token id); absent = where the last step left it. */
  starterTokenId: z.optional(z.nullable(elementId)),
  /** The coach's cue: a caption on playback and in Present. */
  cue: z.optional(z.nullable(z.string().check(z.maxLength(STEP_CUE_MAX)))),
});

/**
 * A formation placed on the board as one object: its slotted tokens of that side move,
 * select and ungroup together. `formationId` (home) stays for lineups and older readers.
 */
export const BoardFormationSchema = z.object({
  side: z.enum(["home", "away"]),
  formationId: z.string().check(z.maxLength(20)),
});

const BoardContentBase = z.object({
  schemaVersion: z.literal(BOARD_SCHEMA_VERSION),
  mode: z.enum(BOARD_MODES),
  surfaceId: z.nullable(z.custom<SurfaceId>(isSurfaceId, { message: "Unknown surface" })),
  formationId: z.nullable(z.string().check(z.maxLength(20))),
  /** Absent on boards saved before formations were objects — read with `boardFormations`. */
  formations: z.optional(z.array(BoardFormationSchema).check(z.maxLength(2))),
  layers: z.array(LayerSchema).check(z.minLength(1), z.maxLength(12)),
  tokens: z.array(TokenSchema).check(z.maxLength(60)),
  arrows: z.array(ArrowSchema).check(z.maxLength(120)),
  zones: z.array(ZoneSchema).check(z.maxLength(40)),
  equipment: z.array(EquipmentSchema).check(z.maxLength(120)),
  notes: z.array(NoteSchema).check(z.maxLength(40)),
  frames: z.array(FrameSchema).check(z.maxLength(50)),
  swim: z.nullable(SwimPlanSchema),
  sequence: z.nullable(TechniqueSequenceSchema),
  /** Steps' cues as captions on playback and in Present (absent = on). */
  showCues: z.optional(z.boolean()),
});

export const BoardContentSchema = BoardContentBase.check(
  z.superRefine((b, ctx) => {
    const layers = new Set(b.layers.map((l) => l.id));
    const seen = new Set<string>();
    const elements = [...b.tokens, ...b.arrows, ...b.zones, ...b.equipment, ...b.notes];
    elements.forEach((e) => {
      if (seen.has(e.id))
        ctx.addIssue({ code: "custom", message: `Duplicate element id "${e.id}"`, path: ["id"] });
      seen.add(e.id);
      if (!layers.has(e.layerId))
        ctx.addIssue({
          code: "custom",
          message: `Element "${e.id}" is on a missing layer`,
          path: ["layerId"],
        });
    });
    const sides = (b.formations ?? []).map((f) => f.side);
    if (new Set(sides).size !== sides.length)
      ctx.addIssue({ code: "custom", message: "One formation per side", path: ["formations"] });
    const tokens = new Set(b.tokens.map((t) => t.id));
    b.arrows.forEach((a, i) => {
      for (const end of [a.fromTokenId, a.toTokenId])
        if (end && !tokens.has(end))
          ctx.addIssue({
            code: "custom",
            message: `Arrow "${a.id}" points at a missing token`,
            path: ["arrows", i],
          });
      // Validate style-specific constraints
      if (a.style === "line" && a.points.length !== 4)
        ctx.addIssue({
          code: "custom",
          message: `Arrow "${a.id}" with style "line" must have exactly 4 coordinates (2 points)`,
          path: ["arrows", i, "points"],
        });
      if (a.style === "freehand" && a.points.length > 40)
        ctx.addIssue({
          code: "custom",
          message: `Arrow "${a.id}" with style "freehand" cannot have more than 40 coordinates`,
          path: ["arrows", i, "points"],
        });
    });
    b.notes.forEach((n, i) => {
      if (n.style === "marker" && (n.text.length < 1 || n.text.length > 3))
        ctx.addIssue({
          code: "custom",
          message: `Note "${n.id}" with style "marker" must have 1-3 character text`,
          path: ["notes", i, "text"],
        });
    });
    const movable = new Set([...b.tokens, ...b.equipment].map((e) => e.id));
    b.frames.forEach((f, i) => {
      for (const id of Object.keys(f.positions))
        if (!movable.has(id))
          ctx.addIssue({
            code: "custom",
            message: `Keyframe ${i + 1} moves a missing element`,
            path: ["frames", i],
          });
    });
    const patchable = new Set(
      [...b.tokens, ...b.zones, ...b.equipment, ...b.notes].map((e) => e.id),
    );
    b.frames.forEach((f, i) => {
      if (f.patches) {
        for (const id of Object.keys(f.patches))
          if (!patchable.has(id))
            ctx.addIssue({
              code: "custom",
              message: `Keyframe ${i + 1} patches a missing element`,
              path: ["frames", i],
            });
      }
    });
    // A zone's players and a step's starter: a token still on the board must be the right kind
    // (one taken off since is ignored by readers, so removing a player never blocks a save).
    const kindOf = new Map(b.tokens.map((t) => [t.id, t.kind]));
    b.zones.forEach((zone, i) => {
      const players = zone.players ?? [];
      if (zone.audience === "players" ? !players.length : players.length)
        ctx.addIssue({
          code: "custom",
          message: `Zone "${zone.id}" names players only when it is for chosen players`,
          path: ["zones", i, "players"],
        });
      if (players.some((id) => (kindOf.get(id) ?? "player") !== "player"))
        ctx.addIssue({
          code: "custom",
          message: `Zone "${zone.id}" is for a token that isn't one of our players`,
          path: ["zones", i, "players"],
        });
    });
    b.frames.forEach((f, i) => {
      const kind = f.starterTokenId ? kindOf.get(f.starterTokenId) : undefined;
      if (kind === "ball" || kind === "coach")
        ctx.addIssue({
          code: "custom",
          message: `Keyframe ${i + 1} starts with the ball at a ${kind}`,
          path: ["frames", i, "starterTokenId"],
        });
    });
    const athletes = b.tokens.filter((t) => t.athleteId).map((t) => t.athleteId);
    if (new Set(athletes).size !== athletes.length)
      ctx.addIssue({
        code: "custom",
        message: "An athlete appears on the board twice",
        path: ["tokens"],
      });
    if (b.mode === "field" && !b.surfaceId)
      ctx.addIssue({
        code: "custom",
        message: "A field board needs a surface",
        path: ["surfaceId"],
      });
    if (b.mode === "sets" && !b.swim)
      ctx.addIssue({ code: "custom", message: "A set board needs a swim plan", path: ["swim"] });
    if (b.mode === "sequence" && !b.sequence)
      ctx.addIssue({
        code: "custom",
        message: "A sequence board needs a technique sequence",
        path: ["sequence"],
      });
  }),
);

export type BoardContent = z.output<typeof BoardContentBase>;
export type BoardLayer = z.output<typeof LayerSchema>;
export type BoardToken = z.output<typeof TokenSchema>;
export type BoardArrow = z.output<typeof ArrowSchema>;
export type BoardZone = z.output<typeof ZoneSchema>;
export type BoardEquipment = z.output<typeof EquipmentSchema>;
export type BoardPropRef = z.output<typeof BoardPropRefSchema>;
export type BoardNote = z.output<typeof NoteSchema>;
export type BoardFrame = z.output<typeof FrameSchema>;
export type BoardFormation = z.output<typeof BoardFormationSchema>;

/** Any element on a field board, tagged by collection. */
export type BoardElement =
  | ({ el: "token" } & BoardToken)
  | ({ el: "arrow" } & BoardArrow)
  | ({ el: "zone" } & BoardZone)
  | ({ el: "equipment" } & BoardEquipment)
  | ({ el: "note" } & BoardNote);

/** Bottom → top. Players sit above arrows so a run starting at a player still picks the player. */
export const DEFAULT_LAYERS: readonly BoardLayer[] = [
  { id: "equipment", name: "Equipment", visible: true, locked: false },
  { id: "zones", name: "Zones", visible: true, locked: false },
  { id: "drawing", name: "Arrows", visible: true, locked: false },
  { id: "players", name: "Players", visible: true, locked: false },
  { id: "notes", name: "Notes", visible: true, locked: false },
];

/** The layer a new element of each kind lands on by default. */
export const DEFAULT_LAYER_FOR: Readonly<Record<BoardElement["el"], string>> = {
  token: "players",
  arrow: "drawing",
  zone: "zones",
  equipment: "equipment",
  note: "notes",
};

export function emptyBoardContent(
  mode: BoardMode,
  surfaceId: SurfaceId | null,
  opts: { title?: string } = {},
): BoardContent {
  return {
    schemaVersion: BOARD_SCHEMA_VERSION,
    mode,
    surfaceId: mode === "field" ? (surfaceId ?? "generic-field") : null,
    formationId: null,
    layers: DEFAULT_LAYERS.map((l) => ({ ...l })),
    tokens: [],
    arrows: [],
    zones: [],
    equipment: [],
    notes: [],
    frames: [],
    swim:
      mode === "sets"
        ? {
            poolLength: 25,
            blocks: [
              { id: "warm", title: "Warm-up", rounds: 1, sets: [] },
              { id: "main", title: "Main set", rounds: 1, sets: [] },
              { id: "down", title: "Swim-down", rounds: 1, sets: [] },
            ],
            lanes: [],
          }
        : null,
    sequence:
      mode === "sequence"
        ? { title: opts.title ?? "Combination", beltLevel: null, tempoSec: 2, steps: [] }
        : null,
  };
}

export class BoardParseError extends Error {
  constructor(
    message: string,
    readonly issues: readonly { path: string; message: string }[],
  ) {
    super(message);
    this.name = "BoardParseError";
  }
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * v0 (the first prototype export) had no layers, no `mode` and no keyframes; every
 * element sat on one canvas. Migrate it onto the default layers.
 */
function migrateV0(doc: Json): Json {
  const withLayer = (items: unknown, layerId: string, extra: Json = {}) =>
    Array.isArray(items) ? items.map((i) => (isObj(i) ? { layerId, ...extra, ...i } : i)) : [];
  return {
    schemaVersion: 1,
    mode: "field",
    surfaceId: doc.surfaceId ?? "generic-field",
    formationId: doc.formationId ?? null,
    layers: DEFAULT_LAYERS,
    tokens: withLayer(doc.tokens, "players", {
      athleteId: null,
      number: null,
      role: null,
      slotId: null,
      note: null,
    }),
    arrows: withLayer(doc.arrows, "drawing", {
      fromTokenId: null,
      toTokenId: null,
      appearsAt: 0,
      label: null,
    }),
    zones: withLayer(doc.zones, "zones", { tone: "accent", label: null }),
    equipment: withLayer(doc.equipment, "equipment", { rotation: 0 }),
    notes: withLayer(doc.notes, "notes"),
    frames: [],
    swim: null,
    sequence: null,
  };
}

const MIGRATIONS: Readonly<Record<number, (doc: Json) => Json>> = { 0: migrateV0 };

/** Brings any stored board document to the current schema version (no validation). */
export function migrateBoardContent(input: unknown): unknown {
  if (!isObj(input)) return input;
  let doc = input;
  let v = typeof doc.schemaVersion === "number" ? doc.schemaVersion : 0;
  while (v < BOARD_SCHEMA_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) break;
    doc = step(doc);
    v = typeof doc.schemaVersion === "number" ? doc.schemaVersion : v + 1;
  }
  return doc;
}

/** Migrates and validates; throws `BoardParseError` with a path per issue. */
export function parseBoardContent(input: unknown): BoardContent {
  const res = BoardContentSchema.safeParse(migrateBoardContent(input));
  if (res.success) return res.data;
  const issues = res.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  throw new BoardParseError(issues[0]?.message ?? "Invalid board", issues);
}

export function safeParseBoardContent(
  input: unknown,
): { ok: true; content: BoardContent } | { ok: false; error: BoardParseError } {
  try {
    return { ok: true, content: parseBoardContent(input) };
  } catch (e) {
    if (e instanceof BoardParseError) return { ok: false, error: e };
    throw e;
  }
}

/** The element with this id, tagged, or null. */
export function findElement(b: BoardContent, id: string): BoardElement | null {
  const t = b.tokens.find((x) => x.id === id);
  if (t) return { el: "token", ...t };
  const a = b.arrows.find((x) => x.id === id);
  if (a) return { el: "arrow", ...a };
  const zone = b.zones.find((x) => x.id === id);
  if (zone) return { el: "zone", ...zone };
  const e = b.equipment.find((x) => x.id === id);
  if (e) return { el: "equipment", ...e };
  const n = b.notes.find((x) => x.id === id);
  return n ? { el: "note", ...n } : null;
}

/** A fresh element id not used on this board: "t7", "a3", … */
export function nextElementId(b: BoardContent, prefix: string): string {
  const used = new Set(
    [...b.tokens, ...b.arrows, ...b.zones, ...b.equipment, ...b.notes, ...b.frames].map(
      (e) => e.id,
    ),
  );
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/**
 * Concurrent edits on a Live Board can merge into zone and step references the schema refuses
 * (one coach switches a zone to the whole team while another picks its players; a starter token
 * becomes the ball). Bring them back to a shape that saves, keeping every instruction and cue:
 * a chosen-players zone with nobody chosen goes to the whole team, players on a whole-team zone
 * are dropped, opponents / the ball / coaches leave a zone's players, and a step that would start
 * with the ball at the ball or a coach starts where the last step left it.
 */
export function repairZoneAssignments(c: BoardContent): BoardContent {
  const kindOf = new Map(c.tokens.map((t) => [t.id, t.kind]));
  const ours = (id: string) => (kindOf.get(id) ?? "player") === "player";
  return {
    ...c,
    zones: c.zones.map((zone) => {
      const { audience, players, ...rest } = zone;
      const kept = (players ?? []).filter(ours);
      if (audience === "players" && kept.length) return { ...rest, audience, players: kept };
      return audience === "team" ? { ...rest, audience } : rest;
    }),
    frames: c.frames.map((f) => {
      const kind = f.starterTokenId ? kindOf.get(f.starterTokenId) : undefined;
      return kind === "ball" || kind === "coach" ? { ...f, starterTokenId: null } : f;
    }),
  };
}
