import { deg, rectCentre, rectInside, round } from "../model/geometry";
import { KINDS, kindOf } from "../model/kinds";
import {
  type Building,
  type Gate,
  type GeoPin,
  type Level,
  type PathShape,
  type Rect,
  type Space,
  type Vec2,
  type VenueModel,
} from "../model/model";

/*
 * Editing operations on a venue model (VENUE-3D-REQUIREMENTS E1, E3, E4). Pure functions, no React and no
 * three.js: each takes a model and returns a NEW model (the input is never changed), and the result is meant
 * to pass `parseVenueModel`. An operation that has nothing to do (an id that is not there, a value that would
 * break the schema) returns the same model object, so a caller can tell "nothing changed" by identity.
 * `at` points are metres in the plan frame (x right, y down). No clock and no randomness: ids are the next
 * free `<prefix>-<n>`, so the same steps give the same model.
 */

/** A programming error in a call (an unknown building, a part with no whole); the editor never makes one. */
export class VenueEditError extends Error {
  constructor(
    readonly reason:
      | "unknown_building"
      | "unknown_space"
      | "part_needs_whole"
      | "too_many"
      | "bad_kind",
    message: string,
  ) {
    super(message);
    this.name = "VenueEditError";
  }
}

export const MIN_SIDE = 0.5;
export const MAX_SIDE = 2000;
const MAX_SPACES = 300;
const MAX_BUILDINGS = 50;
const MAX_LEVELS = 12;
const KIND_KEY = /^[a-z0-9-]+$/;

const r2 = (v: number) => round(v, 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rectOf = (x: number, y: number, w: number, d: number): Rect => [r2(x), r2(y), r2(w), r2(d)];

/** Rotation as the schema likes it: in (-180, 180]. */
export function normaliseRotation(degrees: number): number {
  let d = degrees % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return r2(d);
}

// --- ids and names --------------------------------------------------------------------------------

function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const id = `${prefix}-${n}`;
    if (!used.has(id)) return id;
  }
}

export const nextSpaceId = (m: VenueModel, kindKey: string) =>
  nextId(
    kindKey,
    m.spaces.map((s) => s.id),
  );
export const nextBuildingId = (m: VenueModel) =>
  nextId(
    "building",
    m.buildings.map((b) => b.id),
  );
export const nextGateId = (m: VenueModel) =>
  nextId(
    "gate",
    m.gates.map((g) => g.id),
  );
export const nextPathId = (m: VenueModel) =>
  nextId(
    "path",
    m.paths.map((p) => p.id),
  );

/** "Padel court" for the kind `padel`; the explanatory bracket of a label is not part of a name. */
export const kindBaseName = (kindKey: string) => kindOf(kindKey).label.replace(/\s*\(.*\)\s*$/, "");

/** `base 1`, `base 2`, ...: the first name nobody uses yet. */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const name = `${base} ${n}`;
    if (!used.has(name)) return name;
  }
}

// --- helpers --------------------------------------------------------------------------------------

const replaceSpace = (m: VenueModel, id: string, next: (s: Space) => Space): VenueModel => {
  let hit = false;
  const spaces = m.spaces.map((s) => {
    if (s.id !== id) return s;
    hit = true;
    return next(s);
  });
  return hit ? { ...m, spaces } : m;
};

/** The ids of a space and all its parts, parts of parts included. */
export function withParts(m: VenueModel, id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of m.spaces)
      if (s.parentId && out.has(s.parentId) && !out.has(s.id)) {
        out.add(s.id);
        grew = true;
      }
  }
  return out;
}

const rotateAbout = (p: Vec2, c: Vec2, degrees: number): Vec2 => {
  const a = deg(degrees);
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * cs - dy * sn, c[1] + dx * sn + dy * cs];
};

/** Move `rect` by the smallest shift that puts it inside `outer`, when it fits at all. */
function fitInside(rect: Rect, outer: Rect): Rect {
  if (rect[2] > outer[2] || rect[3] > outer[3]) return rect;
  const x = clamp(rect[0], outer[0], outer[0] + outer[2] - rect[2]);
  const y = clamp(rect[1], outer[1], outer[1] + outer[3] - rect[3]);
  return rectOf(x, y, rect[2], rect[3]);
}

// --- spaces ---------------------------------------------------------------------------------------

export interface AddSpaceOptions {
  id?: string;
  name?: string;
  /** [width, depth] in metres; the kind's standard size when missing. */
  size?: Vec2;
  rotation?: number;
  resourceId?: string | null;
  use?: string;
  /** Inside a building: the building and the index of its level (default 0). */
  buildingId?: string | null;
  level?: number | null;
  /** A part of this space (a half pitch, a lane): the kind `part` needs it. */
  parentId?: string | null;
}

/**
 * Put a space of a library kind on the plan at its standard size. `at` is where its CENTRE goes. A padel court
 * dropped anywhere is 20 x 10 m. A part (kind `part`) takes the left half of its whole, turned the same way.
 */
export function addSpace(
  m: VenueModel,
  kindKey: string,
  at: Vec2,
  opts: AddSpaceOptions = {},
): VenueModel {
  if (!KIND_KEY.test(kindKey))
    throw new VenueEditError("bad_kind", `"${kindKey}" is not a kind key`);
  if (m.spaces.length >= MAX_SPACES)
    throw new VenueEditError("too_many", `a venue holds ${MAX_SPACES} spaces at most`);
  const info = kindOf(kindKey);
  const id = opts.id && !m.spaces.some((s) => s.id === opts.id) ? opts.id : nextSpaceId(m, kindKey);
  const name =
    opts.name?.trim() ||
    uniqueName(
      kindBaseName(kindKey),
      m.spaces.map((s) => s.name),
    );

  let parent: Space | undefined;
  if (opts.parentId) {
    parent = m.spaces.find((s) => s.id === opts.parentId);
    if (!parent) throw new VenueEditError("unknown_space", `no space "${opts.parentId}"`);
  } else if (info.group === "part")
    throw new VenueEditError("part_needs_whole", "a part needs the space it is a part of");

  let buildingId = opts.buildingId ?? null;
  let level = opts.level ?? null;
  let rect: Rect;
  let rotation = normaliseRotation(opts.rotation ?? 0);
  if (parent) {
    const [pw, pd] = opts.size ?? [Math.max(MIN_SIDE, parent.rect[2] / 2), parent.rect[3]];
    const pc = rectCentre(parent.rect);
    const centre = opts.size
      ? at
      : rotateAbout([pc[0] - parent.rect[2] / 4, pc[1]], pc, parent.rotation);
    rect = rectOf(centre[0] - pw / 2, centre[1] - pd / 2, pw, pd);
    rotation = parent.rotation;
    buildingId = parent.buildingId;
    level = parent.level;
  } else {
    const [w, d] = opts.size ?? info.standard;
    const cw = clamp(w, MIN_SIDE, MAX_SIDE);
    const cd = clamp(d, MIN_SIDE, MAX_SIDE);
    rect = rectOf(at[0] - cw / 2, at[1] - cd / 2, cw, cd);
  }
  if (buildingId) {
    const b = m.buildings.find((x) => x.id === buildingId);
    if (!b) throw new VenueEditError("unknown_building", `no building "${buildingId}"`);
    level = clamp(level ?? 0, 0, b.levels.length - 1);
    rotation = 0;
    rect = fitInside(rect, b.rect);
  } else level = null;

  const space: Space = {
    id,
    resourceId: opts.resourceId ?? null,
    name,
    kind: kindKey,
    ...(opts.use ? { use: opts.use } : {}),
    rect,
    rotation,
    buildingId,
    level,
    ...(parent ? { parentId: parent.id } : {}),
  };
  return { ...m, spaces: [...m.spaces, space] };
}

/** Move a space and its parts by `delta` metres. */
export function moveSpace(m: VenueModel, id: string, delta: Vec2): VenueModel {
  if (!m.spaces.some((s) => s.id === id) || (delta[0] === 0 && delta[1] === 0)) return m;
  const ids = withParts(m, id);
  return {
    ...m,
    spaces: m.spaces.map((s) =>
      ids.has(s.id)
        ? { ...s, rect: rectOf(s.rect[0] + delta[0], s.rect[1] + delta[1], s.rect[2], s.rect[3]) }
        : s,
    ),
  };
}

/**
 * Turn a space to `degrees` (clockwise, about its centre) and its parts with it, about the whole's centre. A
 * space inside a building cannot be turned in schema 1, so it is left as it is.
 */
export function rotateSpace(m: VenueModel, id: string, degrees: number): VenueModel {
  const s = m.spaces.find((x) => x.id === id);
  if (!s || s.buildingId) return m;
  const to = normaliseRotation(degrees);
  if (to === s.rotation) return m;
  const by = to - s.rotation;
  const c = rectCentre(s.rect);
  const ids = withParts(m, id);
  return {
    ...m,
    spaces: m.spaces.map((x) => {
      if (!ids.has(x.id)) return x;
      if (x.id === id) return { ...x, rotation: to };
      const xc = rotateAbout(rectCentre(x.rect), c, by);
      return {
        ...x,
        rect: rectOf(xc[0] - x.rect[2] / 2, xc[1] - x.rect[3] / 2, x.rect[2], x.rect[3]),
        rotation: normaliseRotation(x.rotation + by),
      };
    }),
  };
}

/** Give a space exactly this rectangle (the result of a resize handle); sides stay within 0.5 m to 2000 m. */
export function setSpaceRect(m: VenueModel, id: string, rect: Rect): VenueModel {
  const w = clamp(rect[2], MIN_SIDE, MAX_SIDE);
  const d = clamp(rect[3], MIN_SIDE, MAX_SIDE);
  const next = rectOf(rect[0], rect[1], w, d);
  return replaceSpace(m, id, (s) =>
    s.rect.every((v, i) => v === next[i]) ? s : { ...s, rect: next },
  );
}

/** Resize to [width, depth] keeping the centre (or the top-left corner with anchor "start"). */
export function resizeSpace(
  m: VenueModel,
  id: string,
  size: Vec2,
  anchor: "centre" | "start" = "centre",
): VenueModel {
  const s = m.spaces.find((x) => x.id === id);
  if (!s) return m;
  const w = clamp(size[0], MIN_SIDE, MAX_SIDE);
  const d = clamp(size[1], MIN_SIDE, MAX_SIDE);
  if (anchor === "start") return setSpaceRect(m, id, [s.rect[0], s.rect[1], w, d]);
  const c = rectCentre(s.rect);
  return setSpaceRect(m, id, [c[0] - w / 2, c[1] - d / 2, w, d]);
}

export function renameSpace(m: VenueModel, id: string, name: string): VenueModel {
  const next = name.trim().slice(0, 80);
  if (!next) return m;
  return replaceSpace(m, id, (s) => (s.name === next ? s : { ...s, name: next }));
}

/** Change what a space is. Its size stays; the numbers that belong to the old kind (`spec`) are dropped. */
export function setSpaceKind(m: VenueModel, id: string, kindKey: string): VenueModel {
  if (!KIND_KEY.test(kindKey) || (kindKey !== "slab" && !KINDS[kindKey])) return m;
  return replaceSpace(m, id, (s) => {
    if (s.kind === kindKey) return s;
    const { spec: _spec, ...rest } = s;
    return { ...rest, kind: kindKey };
  });
}

/**
 * Draw a schedule space with this shape (`res_…`), or unlink it (null). A schedule space is drawn by one shape
 * only, so the shape that had it loses the link.
 */
export function linkSpace(m: VenueModel, id: string, resourceId: string | null): VenueModel {
  if (!m.spaces.some((s) => s.id === id)) return m;
  let changed = false;
  const spaces = m.spaces.map((s) => {
    if (s.id === id) {
      if (s.resourceId === resourceId) return s;
      changed = true;
      return { ...s, resourceId };
    }
    if (resourceId && s.resourceId === resourceId) {
      changed = true;
      return { ...s, resourceId: null };
    }
    return s;
  });
  return changed ? { ...m, spaces } : m;
}

/** Remove a space and its parts. The schedule space it drew is untouched (D2). */
export function removeSpace(m: VenueModel, id: string): VenueModel {
  if (!m.spaces.some((s) => s.id === id)) return m;
  const gone = withParts(m, id);
  return { ...m, spaces: m.spaces.filter((s) => !gone.has(s.id)) };
}

// --- buildings and levels (E4) --------------------------------------------------------------------

export interface AddBuildingOptions {
  id?: string;
  name?: string;
  /** The first level; "Ground", "G", 4.5 m when missing. */
  level?: { name: string; short: string; height: number };
  roof?: Building["roof"];
}

/** Draw a building from its footprint, with one level. Add the others with `addLevel`. */
export function addBuilding(
  m: VenueModel,
  footprint: Rect,
  opts: AddBuildingOptions = {},
): VenueModel {
  if (m.buildings.length >= MAX_BUILDINGS)
    throw new VenueEditError("too_many", `a venue holds ${MAX_BUILDINGS} buildings at most`);
  const id = opts.id && !m.buildings.some((b) => b.id === opts.id) ? opts.id : nextBuildingId(m);
  const lv = opts.level ?? { name: "Ground", short: "G", height: 4.5 };
  const b: Building = {
    id,
    name:
      opts.name?.trim() ||
      uniqueName(
        "Building",
        m.buildings.map((x) => x.name),
      ),
    rect: rectOf(
      footprint[0],
      footprint[1],
      clamp(footprint[2], MIN_SIDE, MAX_SIDE),
      clamp(footprint[3], MIN_SIDE, MAX_SIDE),
    ),
    roof: opts.roof ?? { type: "flat", rise: 0 },
    levels: [{ id: lv.short, name: lv.name, short: lv.short, height: lv.height }],
    cores: [],
    openings: [],
  };
  return { ...m, buildings: [...m.buildings, b] };
}

const replaceBuilding = (m: VenueModel, id: string, next: (b: Building) => Building) => {
  let hit = false;
  const buildings = m.buildings.map((b) => {
    if (b.id !== id) return b;
    hit = true;
    return next(b);
  });
  return hit ? { ...m, buildings } : m;
};

const shift = (r: Rect, dx: number, dy: number): Rect => rectOf(r[0] + dx, r[1] + dy, r[2], r[3]);

/** Move a building, its rooms and the rectangles that belong to it, by `delta` metres. */
export function moveBuilding(m: VenueModel, id: string, delta: Vec2): VenueModel {
  if (!m.buildings.some((b) => b.id === id) || (delta[0] === 0 && delta[1] === 0)) return m;
  const [dx, dy] = delta;
  const moved = replaceBuilding(m, id, (b) => ({
    ...b,
    rect: shift(b.rect, dx, dy),
    cores: b.cores.map((c) => ({ ...c, rect: shift(c.rect, dx, dy) })),
    levels: b.levels.map((l) => ({
      ...l,
      ...(l.enclose ? { enclose: l.enclose.map((r) => shift(r, dx, dy)) } : {}),
      ...(l.voids ? { voids: l.voids.map((r) => shift(r, dx, dy)) } : {}),
      ...(l.deck ? { deck: shift(l.deck, dx, dy) } : {}),
    })),
  }));
  return {
    ...moved,
    spaces: moved.spaces.map((s) =>
      s.buildingId === id ? { ...s, rect: shift(s.rect, dx, dy) } : s,
    ),
  };
}

/**
 * Give a building a new footprint (a resize). The levels' own rectangles (enclosed volumes, voids, the deck) and
 * the cores that no longer fit inside it are dropped, so the building draws plain again; its rooms stay.
 */
export function setBuildingRect(m: VenueModel, id: string, footprint: Rect): VenueModel {
  const rect = rectOf(
    footprint[0],
    footprint[1],
    clamp(footprint[2], MIN_SIDE, MAX_SIDE),
    clamp(footprint[3], MIN_SIDE, MAX_SIDE),
  );
  return replaceBuilding(m, id, (b) => {
    if (b.rect.every((v, i) => v === rect[i])) return b;
    const fits = (r: Rect) => rectInside(r, rect);
    return {
      ...b,
      rect,
      cores: b.cores.filter((c) => fits(c.rect)),
      levels: b.levels.map((l) => {
        const next: Level = { ...l };
        if (l.enclose) {
          const kept = l.enclose.filter(fits);
          if (kept.length) next.enclose = kept;
          else delete next.enclose;
        }
        if (l.voids) {
          const kept = l.voids.filter(fits);
          if (kept.length) next.voids = kept;
          else delete next.voids;
        }
        if (l.deck && !fits(l.deck)) delete next.deck;
        return next;
      }),
    };
  });
}

export function renameBuilding(m: VenueModel, id: string, name: string): VenueModel {
  const next = name.trim().slice(0, 80);
  if (!next) return m;
  return replaceBuilding(m, id, (b) => (b.name === next ? b : { ...b, name: next }));
}

/** Take a building away; its rooms stay on the plan as outdoor spaces (nothing drawn is lost). */
export function removeBuilding(m: VenueModel, id: string): VenueModel {
  if (!m.buildings.some((b) => b.id === id)) return m;
  return {
    ...m,
    buildings: m.buildings.filter((b) => b.id !== id),
    spaces: m.spaces.map((s) => {
      if (s.buildingId !== id) return s;
      const { levels: _levels, ...rest } = s;
      return { ...rest, buildingId: null, level: null };
    }),
  };
}

/** Add a level on top of a building's levels. Height is floor to floor, 2 m to 30 m. */
export function addLevel(
  m: VenueModel,
  buildingId: string,
  name: string,
  short: string,
  height: number,
): VenueModel {
  const b = m.buildings.find((x) => x.id === buildingId);
  const nm = name.trim().slice(0, 80);
  const sh = short.trim().slice(0, 4);
  if (!b || !nm || !sh || b.levels.length >= MAX_LEVELS) return m;
  const used = new Set(b.levels.map((l) => l.id));
  let id = sh.replace(/[^A-Za-z0-9_.:-]/g, "") || "L";
  for (let n = 2; used.has(id); n++) id = `${sh.replace(/[^A-Za-z0-9_.:-]/g, "") || "L"}-${n}`;
  const level: Level = { id, name: nm, short: sh, height: clamp(height, 2, 30) };
  return replaceBuilding(m, buildingId, (x) => ({ ...x, levels: [...x.levels, level] }));
}

/** Change a level's name, short label or height. */
export function updateLevel(
  m: VenueModel,
  buildingId: string,
  index: number,
  patch: Partial<Pick<Level, "name" | "short" | "height">>,
): VenueModel {
  return replaceBuilding(m, buildingId, (b) => {
    const cur = b.levels[index];
    if (!cur) return b;
    const next: Level = {
      ...cur,
      ...(patch.name !== undefined && patch.name.trim()
        ? { name: patch.name.trim().slice(0, 80) }
        : {}),
      ...(patch.short !== undefined && patch.short.trim()
        ? { short: patch.short.trim().slice(0, 4) }
        : {}),
      ...(patch.height !== undefined && Number.isFinite(patch.height)
        ? { height: clamp(patch.height, 2, 30) }
        : {}),
    };
    if (next.name === cur.name && next.short === cur.short && next.height === cur.height) return b;
    return { ...b, levels: b.levels.map((l, i) => (i === index ? next : l)) };
  });
}

/**
 * Take a level away (a building keeps at least one). Rooms that stood on it step down to the level below (or the
 * one above, for the lowest); the levels above shift down by one, and so do the openings on them.
 */
export function removeLevel(m: VenueModel, buildingId: string, index: number): VenueModel {
  const b = m.buildings.find((x) => x.id === buildingId);
  if (!b || b.levels.length <= 1 || index < 0 || index >= b.levels.length) return m;
  const map = (i: number): number | null => (i < index ? i : i === index ? null : i - 1);
  const fallback = Math.max(0, index - 1);
  const next = replaceBuilding(m, buildingId, (x) => ({
    ...x,
    levels: x.levels.filter((_, i) => i !== index),
    openings: x.openings.flatMap((o) => {
      const lv = map(o.level);
      return lv === null ? [] : [{ ...o, level: lv }];
    }),
  }));
  return {
    ...next,
    spaces: next.spaces.map((s) => {
      if (s.buildingId !== buildingId || s.level === null) return s;
      const level = map(s.level) ?? fallback;
      const span = (s.levels ?? [])
        .map(map)
        .filter((v): v is number => v !== null)
        .concat(level);
      const levels = [...new Set(span)].sort((a, c) => a - c);
      const { levels: _drop, ...rest } = s;
      return levels.length > 1 ? { ...rest, level, levels } : { ...rest, level };
    }),
  };
}

/**
 * Put a room on a level of a building (or outdoors with `buildingId` null). A room inside a building cannot be
 * turned, so its rotation goes back to 0; it moves the least it must to stand inside the building's footprint.
 */
export function setRoomLevel(
  m: VenueModel,
  spaceId: string,
  buildingId: string | null,
  level: number | null,
): VenueModel {
  if (buildingId === null)
    return replaceSpace(m, spaceId, (s) => {
      if (s.buildingId === null && s.level === null) return s;
      const { levels: _levels, ...rest } = s;
      return { ...rest, buildingId: null, level: null };
    });
  const b = m.buildings.find((x) => x.id === buildingId);
  if (!b) return m;
  const lv = clamp(Math.trunc(level ?? 0), 0, b.levels.length - 1);
  return replaceSpace(m, spaceId, (s) => {
    const { levels: _levels, ...rest } = s;
    const rect = fitInside(s.rect, b.rect);
    return { ...rest, buildingId, level: lv, rotation: 0, rect };
  });
}

// --- gates, paths, the plot -----------------------------------------------------------------------

const edgeLength = (m: VenueModel, edge: number): number => {
  const o = m.plot.outline;
  const p = o[edge % o.length]!;
  const q = o[(edge + 1) % o.length]!;
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
};

/** A gate on an edge of the plot outline, `at` metres from the edge's start to the gate's centre. */
export function addGate(
  m: VenueModel,
  edge: number,
  at: number,
  width = 4,
  opts: { id?: string; name?: string } = {},
): VenueModel {
  if (!Number.isInteger(edge) || edge < 0 || edge >= m.plot.outline.length || m.gates.length >= 50)
    return m;
  const w = clamp(width, 0.8, 40);
  const len = edgeLength(m, edge);
  if (len < w) return m;
  const id = opts.id && !m.gates.some((g) => g.id === opts.id) ? opts.id : nextGateId(m);
  const gate: Gate = {
    id,
    name:
      opts.name?.trim() ||
      uniqueName(
        "Gate",
        m.gates.map((g) => g.name),
      ),
    edge,
    at: r2(clamp(at, w / 2, len - w / 2)),
    width: r2(w),
  };
  return { ...m, gates: [...m.gates, gate] };
}

/** Change a gate: its name, where it sits on its edge, its width. */
export function updateGate(
  m: VenueModel,
  id: string,
  patch: { name?: string; edge?: number; at?: number; width?: number },
): VenueModel {
  const g = m.gates.find((x) => x.id === id);
  if (!g) return m;
  const edge =
    patch.edge !== undefined &&
    Number.isInteger(patch.edge) &&
    patch.edge >= 0 &&
    patch.edge < m.plot.outline.length
      ? patch.edge
      : g.edge;
  const width = r2(clamp(patch.width ?? g.width, 0.8, 40));
  const len = edgeLength(m, edge);
  if (len < width) return m;
  const next: Gate = {
    ...g,
    name: patch.name?.trim() ? patch.name.trim().slice(0, 80) : g.name,
    edge,
    width,
    at: r2(clamp(patch.at ?? g.at, width / 2, len - width / 2)),
  };
  if (next.name === g.name && next.edge === g.edge && next.width === g.width && next.at === g.at)
    return m;
  return { ...m, gates: m.gates.map((x) => (x.id === id ? next : x)) };
}

export function removeGate(m: VenueModel, id: string): VenueModel {
  return m.gates.some((g) => g.id === id) ? { ...m, gates: m.gates.filter((g) => g.id !== id) } : m;
}

/** A path (a walkway, a drive) through two or more points, `width` metres wide. */
export function addPath(
  m: VenueModel,
  points: Vec2[],
  width = 3,
  opts: { id?: string } = {},
): VenueModel {
  if (points.length < 2 || points.length > 200 || m.paths.length >= 200) return m;
  const id = opts.id && !m.paths.some((p) => p.id === opts.id) ? opts.id : nextPathId(m);
  const path: PathShape = {
    id,
    width: r2(clamp(width, 0.5, 30)),
    points: points.map((p) => [r2(p[0]), r2(p[1])] as Vec2),
  };
  return { ...m, paths: [...m.paths, path] };
}

/** Change a path's width, 0.5 m to 30 m. */
export function updatePath(m: VenueModel, id: string, patch: { width?: number }): VenueModel {
  const p = m.paths.find((x) => x.id === id);
  if (!p || patch.width === undefined || !Number.isFinite(patch.width)) return m;
  const width = r2(clamp(patch.width, 0.5, 30));
  return width === p.width
    ? m
    : { ...m, paths: m.paths.map((x) => (x.id === id ? { ...x, width } : x)) };
}

export function removePath(m: VenueModel, id: string): VenueModel {
  return m.paths.some((p) => p.id === id) ? { ...m, paths: m.paths.filter((p) => p.id !== id) } : m;
}

/**
 * Set the plot: its outline (a closed polygon, at least three points, clockwise on the plan), the venue's pin on
 * the map and the compass bearing of the plan's up. The drawing's extent follows the outline. Gates and the road
 * that name an edge the new outline no longer has are dropped.
 */
export function setPlot(
  m: VenueModel,
  plot: { outline?: Vec2[]; pin?: GeoPin | null; bearingDeg?: number },
): VenueModel {
  let next = m.plot;
  let gates = m.gates;
  if (plot.outline && plot.outline.length >= 3 && plot.outline.length <= 200) {
    const outline = plot.outline.map((p) => [r2(p[0]), r2(p[1])] as Vec2);
    const maxX = Math.max(...outline.map((p) => p[0]));
    const maxY = Math.max(...outline.map((p) => p[1]));
    const size: Vec2 = [Math.max(1, Math.ceil(maxX + 1)), Math.max(1, Math.ceil(maxY + 1))];
    const edges = outline.length;
    next = {
      ...next,
      outline,
      size,
      road: next.road && next.road.edge < edges ? next.road : null,
    };
    gates = gates.filter((g) => g.edge < edges);
  }
  if (plot.pin !== undefined) next = { ...next, pin: plot.pin };
  if (plot.bearingDeg !== undefined && Number.isFinite(plot.bearingDeg))
    next = { ...next, bearingDeg: r2(plot.bearingDeg % 360) };
  return next === m.plot && gates === m.gates ? m : { ...m, plot: next, gates };
}

/** The model a new venue starts from: a plain rectangular plot of `width` x `depth` metres and nothing on it. */
export function emptyVenue(
  name: string,
  size: Vec2,
  opts: { pin?: GeoPin | null; bearingDeg?: number } = {},
): VenueModel {
  const w = clamp(size[0], 10, MAX_SIDE);
  const d = clamp(size[1], 10, MAX_SIDE);
  return {
    schema: 1,
    name: name.trim().slice(0, 80) || "Venue",
    plot: {
      size: [Math.ceil(w), Math.ceil(d)],
      outline: [
        [0, 0],
        [r2(w), 0],
        [r2(w), r2(d)],
        [0, r2(d)],
      ],
      pin: opts.pin ?? null,
      bearingDeg: opts.bearingDeg ?? 0,
      wall: null,
      road: null,
      planting: null,
    },
    buildings: [],
    spaces: [],
    paths: [],
    gates: [],
    fixtures: [],
  };
}
