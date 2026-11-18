/*
 * The drawer model (R1-39): pure, so `node --test` runs it. Widths and their snaps, the remembered
 * width per drawer kind, the `?step=` and `layer=` addresses, and the stack rule (three layers,
 * two visible, the third a full page).
 */

/** The three drawer widths a person can snap to (px); `full` is the fourth. */
export const DRAWER_SNAPS = [560, 760, 1040] as const;
export const DRAWER_MIN_WIDTH = 480;
export const DRAWER_MAX_WIDTH = 1280;
/** A release this close to a snap lands on it. */
export const SNAP_DISTANCE = 40;
/** One arrow key press on the resize handle. */
export const KEY_STEP = 24;

/** The most room a drawer may take: the viewport less the 8px inset each side and a 48px page strip. */
export function maxWidthFor(viewport: number): number {
  return Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, viewport - 64));
}

export function clampWidth(width: number, viewport: number): number {
  if (!Number.isFinite(width)) return DRAWER_SNAPS[0];
  return Math.round(Math.min(maxWidthFor(viewport), Math.max(DRAWER_MIN_WIDTH, width)));
}

/** The nearest snap when within `SNAP_DISTANCE`, otherwise the width itself. */
export function snapWidth(width: number, viewport: number): number {
  const w = clampWidth(width, viewport);
  const near = DRAWER_SNAPS.filter((s) => s <= maxWidthFor(viewport)).reduce<number | null>(
    (best, s) =>
      Math.abs(s - w) <= SNAP_DISTANCE && (best === null || Math.abs(s - w) < Math.abs(best - w))
        ? s
        : best,
    null,
  );
  return near ?? w;
}

/** The next snap above (`1`) or below (`-1`) the width, staying put at the ends. */
export function nextSnap(width: number, direction: 1 | -1, viewport: number): number {
  const snaps = DRAWER_SNAPS.filter((s) => s <= maxWidthFor(viewport));
  if (direction === 1) return snaps.find((s) => s > width) ?? width;
  return [...snaps].reverse().find((s) => s < width) ?? width;
}

/**
 * The width after a drag. `side` is the edge the drawer is docked to: a drawer on the right grows
 * when the pointer moves left, one on the left when it moves right.
 */
export function draggedWidth(
  start: number,
  startX: number,
  x: number,
  // rtl-physical: pointer x is a screen coordinate, so the drag maths needs the physical edge
  side: "left" | "right",
  viewport: number,
): number {
  const delta = side === "right" ? startX - x : x - startX;
  return clampWidth(start + delta, viewport);
}

export const WIDTHS_STORAGE_KEY = "academorix.console.drawer.widths";

/** Keep only finite widths inside the allowed range, keyed by drawer kind. */
export function parseWidths(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof v === "number" &&
      Number.isFinite(v) &&
      v >= DRAWER_MIN_WIDTH &&
      v <= DRAWER_MAX_WIDTH
    )
      out[k] = Math.round(v);
  }
  return out;
}

/** The kind's remembered width, if any. */
export function rememberedWidth(raw: unknown, kind: string): number | null {
  return parseWidths(raw)[kind] ?? null;
}

/** The map with `kind` set to `width`; dropped when it equals the default (nothing to remember). */
export function withWidth(
  map: Record<string, number>,
  kind: string,
  width: number,
  fallback: number,
): Record<string, number> {
  const { [kind]: _old, ...rest } = map;
  return width === fallback ? rest : { ...rest, [kind]: width };
}

/* ---- steps: ?step= ------------------------------------------------------------------------- */

export const STEP_PARAM = "step";

/** The step index from the address (0-based in code, 1-based in the address); out of range → 0. */
export function parseStep(value: string | null, total: number): number {
  if (!value || total <= 0) return 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= total ? n - 1 : 0;
}

/** The address value for a step; the first step has no parameter. */
export function stepValue(index: number): string | null {
  return index <= 0 ? null : String(index + 1);
}

/* ---- layers: layer= ------------------------------------------------------------------------ */

export const LAYER_PARAM = "layer";

/** `layer=guardian.edit` is two stacked layers open, in order. */
export function parseLayers(value: string | null): string[] {
  return (value ?? "").split(".").filter(Boolean).slice(0, MAX_STACKED_LAYERS);
}

export function layersValue(layers: readonly string[]): string | null {
  return layers.length ? layers.join(".") : null;
}

/** The layers after layer `index` (0 = the first stacked layer) is opened (`id`) or closed (null). */
export function withLayer(layers: readonly string[], index: number, id: string | null): string[] {
  const kept = layers.slice(0, index);
  return id === null ? kept : [...kept, id];
}

/* ---- the stack ------------------------------------------------------------------------------ */

/** Route layer + two stacked layers. */
export const MAX_STACK_DEPTH = 3;
export const MAX_STACKED_LAYERS = MAX_STACK_DEPTH - 1;
/** Layers that stay visible at once; the one behind the two is hidden. */
export const VISIBLE_LAYERS = 2;

/** A fourth layer is refused. */
export function canOpenLayer(depth: number): boolean {
  return depth >= 1 && depth <= MAX_STACK_DEPTH;
}

/** The third layer opens as a full page whatever size it asked for. */
export function layerSize<S extends string>(depth: number, asked: S): S | "full" {
  return depth >= MAX_STACK_DEPTH ? "full" : asked;
}

/** Whether the layer at `depth` shows when the deepest open layer is `deepest`. */
export function isLayerVisible(depth: number, deepest: number): boolean {
  return depth > deepest - VISIBLE_LAYERS;
}

/* ---- records open in ------------------------------------------------------------------------ */

export type RecordsOpenIn = "panel" | "page";
export type RouteLayout = "drawer" | "workSurface" | "wizard" | "create";

/**
 * A route draws as a page only when the person chose "A full page", the route is a record
 * (work surfaces, wizards and create flows keep their own layout) and the width is not a phone
 * (phones are always full screen already).
 */
export function presentsAsPage(
  pref: RecordsOpenIn,
  layout: RouteLayout,
  size: string,
  depth: number,
  forced = false,
): boolean {
  return (forced || pref === "page") && layout === "drawer" && size !== "full" && depth === 1;
}

/** Last path segments that mark a create or import flow: these keep their own layout. */
const CREATE_SEGMENTS = new Set(["new", "create", "import", "invite", "add"]);

/**
 * The layout a route drawer keeps when the caller says nothing: a create / import route is a
 * "create" flow. Work surfaces and wizards are marked by the caller (`layout` on the drawer).
 */
export function inferLayout(pathname: string): RouteLayout {
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return CREATE_SEGMENTS.has(last) ? "create" : "drawer";
}

export const VIEW_PARAM = "view";

/** `?view=page` forces the page presentation (what "Open in a new tab" links to). */
export function wantsPageView(value: string | null): boolean {
  return value === "page";
}

/** The address of a record drawn as a full page, for "Open in a new tab". */
export function pageHref(path: string): string {
  const [base, query = ""] = path.split("?");
  const q = new URLSearchParams(query);
  q.set(VIEW_PARAM, "page");
  return `${base}?${q.toString()}`;
}

/* ---- phones (R1-15) ------------------------------------------------------------------------- */

/** Below this width the shell is the phone shell: bottom bar, every overlay a sheet. */
export const PHONE_QUERY = "(max-width: 639px)";

/** The three rest points of a phone sheet, as fractions of the viewport: peek, half, full. */
export const PHONE_REST_POINTS: readonly number[] = [0.35, 0.6, 1];
export const PHONE_PEEK = PHONE_REST_POINTS[0]!;
export const PHONE_HALF = PHONE_REST_POINTS[1]!;
export const PHONE_FULL = 1;

/** A form is always full height: one rest point. Everything else rests at peek, half or full. */
export function phoneRestPoints(hasForm: boolean): readonly number[] {
  return hasForm ? [PHONE_FULL] : PHONE_REST_POINTS;
}

/** Layers a phone shows at once; a third replaces the second and carries a Back button. */
export const PHONE_MAX_DEPTH = 2;

/** On a phone the layer at `depth` is the one that replaces the second (a Back button, full screen). */
export const replacesSecond = (depth: number): boolean => depth > PHONE_MAX_DEPTH;

/** The size a layer takes on a phone: forms and replacing layers are full, as before otherwise. */
export function phoneLayerSize<S extends string>(
  depth: number,
  hasForm: boolean,
  asked: S,
): S | "full" {
  return replacesSecond(depth) || hasForm ? "full" : asked;
}
