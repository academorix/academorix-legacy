/**
 * Coach Studio v2 (plan §13, `studio.layout.v2`): the left tool rail as data — tools grouped by
 * kind, the AI tool last — and the inventory that proves every tool of the old layout is still
 * reachable. Also the drag-and-drop payload from the rail and its keyboard alternative ("place at
 * focus": Enter on a rail tool puts the element where the board's focus is, or the centre).
 *
 * Plain data with type-only imports, so `scripts/__tests__/studio-v2.test.mjs` runs it directly.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { EquipmentKind } from "@academorix/domain";

/** A board tool (the canvas `Tool` union, repeated here as data). */
export type RailTool =
  | "select"
  | "pan"
  | "player"
  | "opponent"
  | "coach"
  | "ball"
  | "arrow:pass"
  | "arrow:run"
  | "arrow:dribble"
  | "arrow:shot"
  | "zone-rect"
  | "zone-ellipse"
  | "text"
  | "draw"
  | "line"
  | "marker"
  | "measure"
  | `equip:${EquipmentKind}`;

export type RailGroupId = "select" | "people" | "equipment" | "lines" | "areas" | "annotate";

export interface RailItem {
  tool: RailTool;
  /** i18n key of the tool's name. */
  label: AcademorixMessageKey;
  /** Keyboard shortcut (same as the old toolbar). */
  key: string | null;
  /** Can be dragged onto the board (a thing that sits at a point). */
  draggable: boolean;
}

export interface RailGroup {
  id: RailGroupId;
  label: AcademorixMessageKey;
  items: RailItem[];
}

const item = (
  tool: RailTool,
  label: AcademorixMessageKey,
  key: string | null,
  draggable = false,
): RailItem => ({
  tool,
  label,
  key,
  draggable,
});

/** The rail for a sport's equipment list (`sport(key).studio.equipment`), in order. */
export function railGroups(equipment: readonly EquipmentKind[]): RailGroup[] {
  return [
    {
      id: "select",
      label: "console.studio.v2.rail.select",
      items: [
        item("select", "console.studio.board.tool.select", "V"),
        item("pan", "console.studio.board.tool.pan", "H"),
      ],
    },
    {
      id: "people",
      label: "console.studio.v2.rail.people",
      items: [
        item("player", "console.studio.inspector.ourPlayer", "P", true),
        item("opponent", "console.studio.inspector.opponent", "O", true),
        item("coach", "console.studio.v2.tool.coach", "C", true),
        item("ball", "console.studio.inspector.ball", "B", true),
      ],
    },
    {
      id: "equipment",
      label: "console.studio.v2.rail.equipment",
      items: equipment.map((k) =>
        item(`equip:${k}`, `console.studio.v2.equipment.${k}`, null, true),
      ),
    },
    {
      id: "lines",
      label: "console.studio.v2.rail.lines",
      items: [
        item("arrow:pass", "console.studio.board.tool.passArrow", "1"),
        item("arrow:run", "console.studio.board.tool.runArrow", "2"),
        item("arrow:dribble", "console.studio.board.tool.dribbleArrow", "3"),
        item("arrow:shot", "console.studio.board.tool.shotArrow", "4"),
        item("line", "console.studio.board.tool.line", "L"),
        item("draw", "console.studio.board.tool.draw", "D"),
      ],
    },
    {
      id: "areas",
      label: "console.studio.v2.rail.areas",
      items: [
        item("zone-rect", "console.studio.board.tool.rectZone", "R"),
        item("zone-ellipse", "console.studio.board.tool.ellipseZone", "E"),
      ],
    },
    {
      id: "annotate",
      label: "console.studio.v2.rail.annotate",
      items: [
        item("text", "console.studio.inspector.text", "T", true),
        item("marker", "console.studio.board.tool.marker", "M", true),
        item("measure", "console.studio.board.tool.measure", "U"),
      ],
    },
  ];
}

/**
 * Everything the old layout offered, by where it lived. The v2 layout must reach each one
 * (`inventoryGaps` is empty) — the test fails the moment a tool is dropped.
 */
export const LEGACY_INVENTORY = {
  tools: [
    "select",
    "pan",
    "player",
    "opponent",
    "ball",
    "arrow:pass",
    "arrow:run",
    "arrow:dribble",
    "arrow:shot",
    "zone-rect",
    "zone-ellipse",
    "text",
    "draw",
    "line",
    "marker",
    "measure",
  ] as readonly RailTool[],
  /** The old toolbar's equipment select: every kind the sport offers. */
  equipment: true,
  /** Panels, modes and actions outside the toolbar. */
  surfaces: [
    "formationPicker",
    "inspector",
    "roster",
    "layers",
    "boardSettings",
    "studioProps",
    "comments",
    "timeline",
    "undoRedo",
    "zoomFit",
    "shortcuts",
    "share",
    "export",
    "studioAi",
    "presence",
    "plan",
    "lineup",
    "replay",
    "presentation",
  ] as readonly string[],
} as const;

/** Where each non-tool surface lives in v2. */
export const V2_SURFACES: Readonly<Record<string, string>> = {
  formationPicker: "contextBar.shapes",
  inspector: "panel.inspector",
  roster: "panel.roster",
  layers: "panel.inspector.layers",
  boardSettings: "panel.inspector.board",
  studioProps: "panel.inspector.studioProps",
  comments: "panel.comments",
  timeline: "sessionStrip",
  undoRedo: "header.undoRedo",
  zoomFit: "board.zoomControls",
  shortcuts: "header.more",
  share: "header.share",
  export: "header.export",
  studioAi: "panel.ai",
  presence: "header.avatars",
  plan: "header.modes.plan",
  lineup: "header.modes.lineup",
  replay: "header.modes.replay",
  presentation: "header.more",
};

/** Old-layout items v2 can't reach (must stay empty). */
export function inventoryGaps(equipment: readonly EquipmentKind[]): string[] {
  const reach = new Set<string>(railGroups(equipment).flatMap((g) => g.items.map((i) => i.tool)));
  const gaps: string[] = [];
  for (const t of LEGACY_INVENTORY.tools) if (!reach.has(t)) gaps.push(t);
  for (const k of equipment) if (!reach.has(`equip:${k}`)) gaps.push(`equip:${k}`);
  for (const s of LEGACY_INVENTORY.surfaces) if (!V2_SURFACES[s]) gaps.push(s);
  return gaps;
}

/** The shortcut → tool map of the rail (unique keys). */
export function railShortcuts(groups: readonly RailGroup[]): Map<string, RailTool> {
  const m = new Map<string, RailTool>();
  for (const g of groups) for (const i of g.items) if (i.key) m.set(i.key.toLowerCase(), i.tool);
  return m;
}

// --- drag and drop ---------------------------------------------------------------------------

/** The MIME type a rail drag carries (HTML5 drag and drop). */
export const RAIL_DRAG_TYPE = "application/x-academorix-studio-tool";

export const encodeRailDrag = (tool: RailTool): string => JSON.stringify({ v: 1, tool });

/** The tool a drop carries, or null for anything else (another app's drag, a file). */
export function decodeRailDrag(
  data: string | null | undefined,
  groups: readonly RailGroup[],
): RailTool | null {
  if (!data) return null;
  try {
    const v = JSON.parse(data) as { v?: unknown; tool?: unknown };
    if (v.v !== 1 || typeof v.tool !== "string") return null;
    const ok = groups.some((g) => g.items.some((i) => i.draggable && i.tool === v.tool));
    return ok ? (v.tool as RailTool) : null;
  } catch {
    return null;
  }
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The keyboard alternative to dragging: where Enter on a rail tool places the element — the
 * board's focus point (the selected element or the last pointer position) when it is inside the
 * playing area, else the centre of the field; nudged 2 m along x for each element already there
 * so repeated presses don't stack.
 */
export function placeAtFocus(
  focus: { x: number; y: number } | null,
  field: Rect,
  occupied: readonly { x: number; y: number }[] = [],
): { x: number; y: number } {
  const inside =
    focus &&
    focus.x >= field.x &&
    focus.x <= field.x + field.w &&
    focus.y >= field.y &&
    focus.y <= field.y + field.h;
  const base = inside ? focus : { x: field.x + field.w / 2, y: field.y + field.h / 2 };
  let p = { x: base.x, y: base.y };
  for (let i = 0; i < 20; i++) {
    if (!occupied.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 0.5)) break;
    const nx = p.x + 2;
    p = { x: nx > field.x + field.w ? field.x + 1 : nx, y: p.y };
  }
  return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
}

/** "x 52.5 m · y 34.0 m" readout parts for a selected element (rounded to 0.1 m). */
export const metresReadout = (p: { x: number; y: number }): { x: string; y: string } => ({
  x: (Math.round(p.x * 10) / 10).toFixed(1),
  y: (Math.round(p.y * 10) / 10).toFixed(1),
});
