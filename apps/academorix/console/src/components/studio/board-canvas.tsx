import type { StudioPlayer } from "@academorix/api";
import {
  distance,
  fitViewport,
  markingPath,
  screenToSurface,
  selectInRect,
  snapAngle,
  snapPoint,
  snapToGrid,
  strokeToArrowPoints,
  measureMetres,
  formatMetres,
  surface as surfaceOf,
  surfaceToScreen,
  zoomAt,
  type ArrowType,
  type BoardContent,
  type BoardToken,
  type ElementPatch,
  type EquipmentKind,
  type Guide,
  type Id,
  type Point,
  type Viewport,
} from "@academorix/domain";
import type Konva from "konva";
import { Group } from "konva/lib/Group";
import { Layer } from "konva/lib/Layer";
import { Stage } from "konva/lib/Stage";
import { Transformer } from "konva/lib/shapes/Transformer";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { useT } from "@/components/i18n/i18n";
import type { BoardPin } from "./board-operations";
import type { MenuTarget } from "./context-menu-model";
import { BoardPictures, type BoardPicture } from "./studio-avatars";
import {
  applyProps,
  clearScene,
  scene,
  SCENE_EVENTS,
  syncChildren,
  type SceneChild,
  type SceneHandlers,
} from "./konva-scene";
import { realisticSurface } from "./pitch/realistic-surface";
import { AI_CURSOR_PAINT, CONE_PAINT, DEPTH, SELECTION_PAINT } from "./pitch/realistic-paint";

import {
  ARROW_PAINT,
  EQUIPMENT_PAINT,
  GROUND_PAINT,
  RUNOFF,
  STATUS_PAINT,
  TOKEN_PAINT,
  ZONE_PAINT,
  tokenRadius,
  wavyPoints,
} from "./palette";

export type Tool =
  | "select"
  | "pan"
  | "player"
  | "opponent"
  | "ball"
  | "coach"
  | `arrow:${ArrowType}`
  | "zone-rect"
  | "zone-ellipse"
  | "text"
  | `equip:${EquipmentKind}`
  | "draw"
  | "line"
  | "marker"
  | "measure";

export interface CanvasHandle {
  /** PNG of the whole surface (selection hidden by the caller first). */
  toDataURL(width?: number): string | null;
  /** Browser client coordinates → surface metres (dnd-kit drops). Null when outside. */
  clientToSurface(clientX: number, clientY: number): Point | null;
  /** Surface metres → browser client coordinates. Null when outside. */
  surfaceToClient(p: Point): { x: number; y: number } | null;
  zoom(factor: number): void;
  fit(): void;
  /** Show this part of the board (metres) as large as it fits: Follow keeps the leader's view. */
  showRect(rect: { x: number; y: number; w: number; h: number }): void;
}

export interface BoardCanvasProps {
  content: BoardContent;
  /** Where movable elements are drawn (keyframe / playback). */
  positions: ReadonlyMap<string, Point>;
  /** Arrows appearing after this keyframe are dimmed (editing) or hidden (playing). */
  keyframe: number;
  playing: boolean;
  tool: Tool;
  selection: readonly string[];
  readOnly: boolean;
  grid: number;
  /** Snap targets (formation slots). */
  anchors: readonly Point[];
  squad: ReadonlyMap<string, StudioPlayer>;
  panHeld: boolean;
  /** Per-element patches at the current step (visibility, zone size, note text). */
  patches?: ReadonlyMap<string, ElementPatch>;
  onSelect(ids: string[], additive: boolean): void;
  /** Drag in progress (`end` seals the undo step). */
  onTranslate(ids: readonly string[], dx: number, dy: number, phase: "move" | "end"): void;
  onPlace(tool: Tool, at: Point): void;
  onArrow(
    type: ArrowType,
    points: number[],
    fromTokenId: string | null,
    toTokenId: string | null,
  ): void;
  onStroke(points: number[]): void;
  onLine(points: [number, number, number, number]): void;
  onZone(shape: "rect" | "ellipse", rect: { x: number; y: number; w: number; h: number }): void;
  onResizeZone(id: string, rect: { x: number; y: number; w: number; h: number }): void;
  /** Live Boards (spec 047): the pointer in surface metres, null when it leaves the canvas. */
  onPointer?(p: Point | null): void;
  /** Live Boards: other Coaches' cursors and selections, drawn in their colours. */
  remote?: readonly RemotePeer[];
  /** Called whenever the zoom scale changes (percent relative to fit). */
  onZoom?(percent: number): void;
  /** The part of the board in view (metres), whenever it changes: shared so others can follow. */
  onViewport?(rect: { x: number; y: number; w: number; h: number }): void;
  /** Context menu: right-click, long-press, or keyboard shortcut. */
  onContextMenu?(target: MenuTarget, client: { x: number; y: number }): void;
  /** Board comments (X.76): numbered pins over the board; pressing one opens its comment. */
  pins?: readonly BoardPin[];
  onPin?(commentId: string): void;
  /**
   * Studio v2 (`studio.layout.v2`): the realistic pitch (goals with nets, stripes, grain,
   * floodlights) and the live metres readout on a single selection. Default: the flat diagram.
   */
  surfaceStyle?: "flat" | "realistic";
  /** Academorix AI cursors on the board (ADR 0039): lime, labelled, with the ids it drafts on. */
  aiCursors?: readonly AiCursor[];
}

/** One member's AI on a Live Board (or this member's own), as the canvas draws it. */
export interface AiCursor {
  key: string;
  /** "Academorix AI for Sara" — already translated. */
  label: string;
  cursor: Point | null;
  drafting: readonly string[];
}

/** Another Coach on a Live Board (spec 047, 4.1). */
export interface RemotePeer {
  key: string;
  name: string;
  colour: string;
  cursor: Point | null;
  selection: readonly string[];
  userId?: string;
  /** The step and the part of the board they have in view (Follow), once they shared it. */
  view?: { step: number; viewport: { x: number; y: number; w: number; h: number } } | null;
}

type Draft =
  | { kind: "marquee"; from: Point; to: Point }
  | { kind: "arrow"; type: ArrowType; from: Point; to: Point; fromTokenId: string | null }
  | { kind: "zone"; shape: "rect" | "ellipse"; from: Point; to: Point }
  | { kind: "pan"; startClient: Point; startView: Viewport }
  | { kind: "stroke"; points: Point[] }
  | { kind: "line"; from: Point; to: Point }
  | { kind: "measure"; from: Point; to: Point };

/** The AI cursor's three speed bars: x, y and length, in screen px beside the pointer. */
const AI_SPEED_BARS: readonly (readonly [number, number, number])[] = [
  [3, 6.4, 9],
  [0.5, 10.8, 12],
  [5, 15.2, 7],
];

let batching = 0;

/**
 * Konva input events run inside one React flush, as they did under react-konva: state a handler
 * sets (a draft, a selection, a drag step) is drawn before the event returns.
 */
function batchInput(run: () => void): void {
  if (batching) {
    run();
    return;
  }
  batching += 1;
  try {
    flushSync(run);
  } finally {
    batching -= 1;
  }
}

const initials = (label: string) =>
  label
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();

export const BoardCanvas = forwardRef<CanvasHandle, BoardCanvasProps>(
  function BoardCanvas(props, ref) {
    const { content, positions, patches, tool, selection, readOnly, grid, anchors, squad } = props;
    const s = surfaceOf(content.surfaceId);
    const vb = s.viewBox;
    const r = tokenRadius(s.field.w);
    // `t` names tokens throughout this file, so the translator is `translate`.
    const translate = useT();

    const wrapRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage>(null);
    const trRef = useRef<Konva.Transformer>(null);
    const hostRef = useRef<HTMLDivElement>(null);
    const viewsRef = useRef<{ back: Konva.Group; front: Konva.Group } | null>(null);
    const stageHandlersRef = useRef<SceneHandlers>({});
    const [size, setSize] = useState({ w: 800, h: 520 });
    const [view, setView] = useState<Viewport>(() => fitViewport(vb, 800, 520));
    // Until the coach zooms or pans, the surface refits whenever the canvas resizes.
    const manual = useRef(false);
    const vbRef = useRef(vb);
    vbRef.current = vb;
    const [draft, setDraft] = useState<Draft | null>(null);
    const [guides, setGuides] = useState<Guide[]>([]);
    const drag = useRef<{ ids: string[]; last: Point } | null>(null);

    // Keep the stage sized to its container; refit when the surface changes.
    useEffect(() => {
      const el = wrapRef.current;
      if (!el) return;
      const ro = new ResizeObserver(([entry]) => {
        if (!entry) return;
        const w = Math.max(200, Math.floor(entry.contentRect.width));
        const h = Math.max(200, Math.floor(entry.contentRect.height));
        setSize({ w, h });
        if (!manual.current) setView(fitViewport(vbRef.current, w, h));
      });
      ro.observe(el);
      return () => ro.disconnect();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
      manual.current = false;
      setView(fitViewport(vb, size.w, size.h));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [content.surfaceId]);

    const fit = useCallback(() => {
      manual.current = false;
      setView(fitViewport(vb, size.w, size.h));
    }, [vb, size]);

    // Report zoom percentage back to parent (for the status bar)
    const onZoom = props.onZoom;
    useEffect(() => {
      if (!onZoom) return;
      if (!size.w || !size.h) return;
      const fitScale = fitViewport(vb, size.w, size.h).scale;
      const percent = Math.round((view.scale / fitScale) * 100);
      onZoom(percent);
    }, [view.scale, vb, size.w, size.h, onZoom]);

    // Report the part of the board in view (metres, 0.1 m), for Follow.
    const onViewport = props.onViewport;
    useEffect(() => {
      if (!onViewport || !size.w || !size.h || view.scale <= 0) return;
      const tl = screenToSurface(view, { x: 0, y: 0 });
      const round = (n: number) => Math.round(n * 10) / 10;
      onViewport({
        x: round(tl.x),
        y: round(tl.y),
        w: round(size.w / view.scale),
        h: round(size.h / view.scale),
      });
    }, [view, size.w, size.h, onViewport]);

    useImperativeHandle(
      ref,
      () => ({
        toDataURL(width = 1600) {
          const stage = stageRef.current;
          if (!stage) return null;
          const tl = surfaceToScreen(view, { x: vb.x, y: vb.y });
          const w = vb.w * view.scale;
          const h = vb.h * view.scale;
          return stage.toDataURL({
            x: tl.x,
            y: tl.y,
            width: w,
            height: h,
            pixelRatio: width / w,
            mimeType: "image/png",
          });
        },
        clientToSurface(clientX, clientY) {
          const box = wrapRef.current?.getBoundingClientRect();
          if (!box) return null;
          if (
            clientX < box.left ||
            clientX > box.right ||
            clientY < box.top ||
            clientY > box.bottom
          )
            return null;
          return screenToSurface(view, { x: clientX - box.left, y: clientY - box.top });
        },
        surfaceToClient(p) {
          const box = wrapRef.current?.getBoundingClientRect();
          if (!box) return null;
          const screen = surfaceToScreen(view, p);
          return { x: box.left + screen.x, y: box.top + screen.y };
        },
        zoom(factor) {
          manual.current = true;
          setView((v) => zoomAt(v, { x: size.w / 2, y: size.h / 2 }, factor));
        },
        fit,
        showRect(rect) {
          if (rect.w <= 0 || rect.h <= 0) return;
          manual.current = true;
          setView(fitViewport(rect, size.w, size.h, 0));
        },
      }),
      [view, vb, size, fit],
    );

    // Transformer follows a single selected zone.
    useEffect(() => {
      const tr = trRef.current;
      const stage = stageRef.current;
      if (!tr || !stage) return;
      const one =
        selection.length === 1 ? content.zones.find((z) => z.id === selection[0]) : undefined;
      const node = one && !readOnly ? stage.findOne(`#${one.id}`) : undefined;
      tr.nodes(node ? [node] : []);
      tr.getLayer()?.batchDraw();
    }, [selection, content.zones, readOnly]);

    const hidden = useMemo(
      () => new Set(content.layers.filter((l) => !l.visible).map((l) => l.id)),
      [content.layers],
    );
    const locked = useMemo(
      () => new Set(content.layers.filter((l) => l.locked).map((l) => l.id)),
      [content.layers],
    );
    const selected = useMemo(() => new Set(selection), [selection]);
    const pos = (id: string, p: Point) => positions.get(id) ?? p;

    const pointer = (): Point | null => {
      const p = stageRef.current?.getPointerPosition();
      return p ? screenToSurface(view, p) : null;
    };
    const tokenAt = (p: Point): BoardToken | null => {
      let best: BoardToken | null = null;
      let bestD = r * 1.3;
      for (const t of content.tokens) {
        if (hidden.has(t.layerId)) continue;
        const patch = patches?.get(t.id);
        if (patch?.visible === false) continue;
        const d = distance(p, pos(t.id, t));
        if (d <= bestD) {
          best = t;
          bestD = d;
        }
      }
      return best;
    };

    const panning = tool === "pan" || props.panHeld;

    // --- context menu handling (spec 056 §23) ----------------------------------------------
    const resolveMenuTarget = (pointerPos: { x: number; y: number } | null): MenuTarget | null => {
      const stage = stageRef.current;
      if (!stage || !pointerPos) return null;
      const p = screenToSurface(view, pointerPos);

      // Token takes precedence
      const token = tokenAt(p);
      if (token) return { kind: "token", id: token.id };

      // Locked layers do not listen, so resolve their elements geometrically: the menu then
      // offers what is allowed while locked (Unlock layer).
      for (const z of content.zones) {
        if (!locked.has(z.layerId) || hidden.has(z.layerId)) continue;
        const patch = patches?.get(z.id);
        if (patch?.visible === false) continue;
        const zx = patch?.x ?? z.x;
        const zy = patch?.y ?? z.y;
        const zw = patch?.w ?? z.w;
        const zh = patch?.h ?? z.h;
        const inside =
          z.shape === "rect"
            ? p.x >= zx && p.x <= zx + zw && p.y >= zy && p.y <= zy + zh
            : ((p.x - (zx + zw / 2)) / (zw / 2)) ** 2 + ((p.y - (zy + zh / 2)) / (zh / 2)) ** 2 <=
              1;
        if (inside) return { kind: "zone", id: z.id };
      }

      // Check for other nodes under the pointer
      const target = stage.getIntersection(pointerPos);
      if (target) {
        const name = target.name();
        // The hit shape may be a child of the element's group (arrows): walk up to the first id.
        let id = target.id();
        for (let n = target.getParent(); !id && n && n !== stage; n = n.getParent()) id = n.id();
        if (content.arrows.some((a) => a.id === id)) return { kind: "arrow", id };
        if (content.zones.some((z) => z.id === id)) return { kind: "zone", id };
        if (content.notes.some((n) => n.id === id)) return { kind: "note", id };
        if (content.equipment.some((e) => e.id === id)) return { kind: "equipment", id };
        // Ground or stage = empty canvas
        if (name === "ground" && !content.arrows.some((a) => selected.has(a.id))) {
          return { kind: "canvas", at: p };
        }

        // Check if target is a descendant of stage (any shape on the stage)
        if (target.getParent()) {
          // Already handled above for specific element types
          // If we got here, it's on the stage but not a known element
        }
      }

      // A selected arrow whose bend moved off the pointer (just curved) still owns its
      // bounding box.
      for (const a of content.arrows) {
        if (!selected.has(a.id) || hidden.has(a.layerId)) continue;
        const xs = a.points.filter((_, i) => i % 2 === 0);
        const ys = a.points.filter((_, i) => i % 2 === 1);
        const pad = 0.6;
        if (
          p.x >= Math.min(...xs) - pad &&
          p.x <= Math.max(...xs) + pad &&
          p.y >= Math.min(...ys) - pad &&
          p.y <= Math.max(...ys) + pad
        )
          return { kind: "arrow", id: a.id };
      }

      // Default to canvas at point
      return { kind: "canvas", at: p };
    };

    // Long-press handling for touch
    const longPressTimer = useRef<number | null>(null);
    const longPressStart = useRef<{ x: number; y: number } | null>(null);

    const startLongPress = (x: number, y: number) => {
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
      longPressStart.current = { x, y };
      longPressTimer.current = window.setTimeout(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const pointerPos = stage.getPointerPosition();
        if (!pointerPos) return;
        const box = wrapRef.current?.getBoundingClientRect();
        if (!box) return;
        const client = { x: box.left + pointerPos.x, y: box.top + pointerPos.y };
        const target = resolveMenuTarget(pointerPos);
        if (target) props.onContextMenu?.(target, client);
      }, 500);
    };

    const cancelLongPress = () => {
      if (longPressTimer.current) {
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
      }
      longPressStart.current = null;
    };

    // --- stage pointer handling ------------------------------------------------------------
    const onDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      const p = pointer();
      if (!p) return;
      const evt = e.evt as MouseEvent;

      // Right-click: don't start a marquee or drawing
      if (evt.button === 2) return;

      if (panning || evt.button === 1) {
        setDraft({
          kind: "pan",
          startClient: { x: evt.clientX ?? 0, y: evt.clientY ?? 0 },
          startView: view,
        });
        return;
      }
      if (readOnly && tool !== "measure") return;
      const onEmpty = e.target === e.target.getStage() || e.target.name() === "ground";
      if (tool === "select") {
        if (onEmpty) {
          if (!evt.shiftKey) props.onSelect([], false);
          setDraft({ kind: "marquee", from: p, to: p });
        }
        return;
      }
      if (tool.startsWith("arrow:")) {
        const from = tokenAt(p);
        const start = from ? pos(from.id, from) : snapToGrid(p, grid);
        setDraft({
          kind: "arrow",
          type: tool.slice(6) as ArrowType,
          from: start,
          to: start,
          fromTokenId: from?.id ?? null,
        });
        return;
      }
      if (tool === "zone-rect" || tool === "zone-ellipse") {
        const at = snapToGrid(p, grid);
        setDraft({
          kind: "zone",
          shape: tool === "zone-rect" ? "rect" : "ellipse",
          from: at,
          to: at,
        });
        return;
      }
      // Draw tool: start collecting points
      if (tool === "draw") {
        setDraft({ kind: "stroke", points: [p] });
        return;
      }
      // Line tool: start a straight line
      if (tool === "line") {
        setDraft({ kind: "line", from: p, to: p });
        return;
      }
      // Marker tool: place on click
      if (tool === "marker") {
        props.onPlace(tool, p);
        return;
      }
      // Measure tool: start a measurement
      if (tool === "measure") {
        setDraft({ kind: "measure", from: p, to: p });
        return;
      }
      // Place tools: players, ball, coach, equipment, text.
      props.onPlace(
        tool,
        snapPoint(p, {
          grid,
          anchors: tool === "player" ? anchors : undefined,
          anchorThreshold: r * 1.5,
        }).point,
      );
    };

    const onMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (props.onPointer) props.onPointer(pointer());
      if (!draft) return;
      const evt = e.evt as MouseEvent;
      if (draft.kind === "pan") {
        manual.current = true;
        setView({
          ...draft.startView,
          x: draft.startView.x + (evt.clientX - draft.startClient.x),
          y: draft.startView.y + (evt.clientY - draft.startClient.y),
        });
        return;
      }
      const p = pointer();
      if (!p) return;
      if (draft.kind === "arrow") {
        const target = tokenAt(p);
        let to =
          target && target.id !== draft.fromTokenId ? pos(target.id, target) : snapToGrid(p, grid);
        if (evt.shiftKey) to = snapAngle(draft.from, to, 15);
        setDraft({ ...draft, to });
      } else if (draft.kind === "zone") {
        setDraft({ ...draft, to: snapToGrid(p, grid) });
      } else if (draft.kind === "stroke") {
        // Append point only if > 0.15m from last
        const last = draft.points[draft.points.length - 1];
        if (!last || distance(last, p) >= 0.15) {
          setDraft({ ...draft, points: [...draft.points, p] });
        }
      } else if (draft.kind === "line") {
        setDraft({ ...draft, to: p });
      } else if (draft.kind === "measure") {
        setDraft({ ...draft, to: p });
      } else {
        setDraft({ ...draft, to: p });
      }
    };

    const onUp = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (!draft) return;
      const evt = e.evt as MouseEvent;
      setDraft(null);
      if (draft.kind === "marquee") {
        if (distance(draft.from, draft.to) < 0.3) return;
        const items = [
          ...content.tokens
            .filter((t) => !hidden.has(t.layerId) && !locked.has(t.layerId))
            .map((t) => ({ id: t.id, ...pos(t.id, t) })),
          ...content.equipment
            .filter((x) => !hidden.has(x.layerId) && !locked.has(x.layerId))
            .map((x) => ({ id: x.id, ...pos(x.id, x) })),
          ...content.notes
            .filter((x) => !hidden.has(x.layerId) && !locked.has(x.layerId))
            .map((x) => ({ id: x.id, x: x.x, y: x.y })),
          ...content.zones
            .filter((x) => !hidden.has(x.layerId) && !locked.has(x.layerId))
            .map((x) => ({ id: x.id, x: x.x + x.w / 2, y: x.y + x.h / 2 })),
          ...content.arrows
            .filter((x) => !hidden.has(x.layerId) && !locked.has(x.layerId))
            .map((x) => ({ id: x.id, x: x.points[0]!, y: x.points[1]! })),
        ];
        props.onSelect(selectInRect(items, draft.from, draft.to), evt.shiftKey);
      } else if (draft.kind === "arrow") {
        if (distance(draft.from, draft.to) < 0.5) return;
        const target = tokenAt(draft.to);
        props.onArrow(
          draft.type,
          [draft.from.x, draft.from.y, draft.to.x, draft.to.y].map(
            (v) => Math.round(v * 100) / 100,
          ),
          draft.fromTokenId,
          target && target.id !== draft.fromTokenId ? target.id : null,
        );
      } else if (draft.kind === "stroke") {
        // Need at least 2 distinct points
        if (draft.points.length < 2) return;
        const points = strokeToArrowPoints(draft.points);
        props.onStroke(points);
      } else if (draft.kind === "line") {
        if (distance(draft.from, draft.to) < 0.5) return;
        props.onLine([draft.from.x, draft.from.y, draft.to.x, draft.to.y] as [
          number,
          number,
          number,
          number,
        ]);
      } else if (draft.kind === "zone") {
        const x = Math.min(draft.from.x, draft.to.x);
        const y = Math.min(draft.from.y, draft.to.y);
        const w = Math.abs(draft.from.x - draft.to.x);
        const h = Math.abs(draft.from.y - draft.to.y);
        if (w > 0.5 && h > 0.5) props.onZone(draft.shape, { x, y, w, h });
      }
      // measure: transient overlay, nothing committed
    };

    const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
      e.evt.preventDefault();
      const p = stageRef.current?.getPointerPosition();
      if (!p) return;
      const factor = Math.exp(-e.evt.deltaY * (e.evt.ctrlKey ? 0.01 : 0.0015));
      manual.current = true;
      setView((v) => zoomAt(v, p, factor, 0.5, 400));
    };

    // --- element dragging with snapping ----------------------------------------------------
    const canDrag = (layerId: string) =>
      !readOnly && !locked.has(layerId) && tool === "select" && !panning;

    const startDrag = (id: string, at: Point, evt: MouseEvent) => {
      const ids = selected.has(id) ? [...selection] : [id];
      if (!selected.has(id)) props.onSelect([id], evt.shiftKey);
      drag.current = { ids, last: at };
    };
    const moveDrag = (node: Konva.Node, snapTokens: boolean) => {
      const d = drag.current;
      if (!d) return;
      const raw = { x: node.x(), y: node.y() };
      const others = content.tokens
        .filter((t) => !d.ids.includes(t.id) && !hidden.has(t.layerId))
        .map((t) => pos(t.id, t));
      const res = snapPoint(raw, {
        grid,
        anchors: snapTokens ? anchors : undefined,
        anchorThreshold: r * 1.2,
        align: snapTokens ? others : undefined,
        alignThreshold: r * 0.5,
        bounds: vb,
      });
      node.position(res.point);
      setGuides(res.guides);
      const dx = res.point.x - d.last.x;
      const dy = res.point.y - d.last.y;
      if (dx || dy) {
        props.onTranslate(d.ids, dx, dy, "move");
        d.last = res.point;
      }
    };
    const endDrag = () => {
      if (drag.current) props.onTranslate(drag.current.ids, 0, 0, "end");
      drag.current = null;
      setGuides([]);
    };

    const click = (id: string) => (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (tool !== "select" || panning) return;
      e.cancelBubble = true;
      const shift = (e.evt as MouseEvent).shiftKey;
      // Pressing an already-selected element keeps the group, so a multi-select drags together.
      if (!shift && selected.has(id)) return;
      props.onSelect([id], shift);
    };

    const ground = GROUND_PAINT[s.ground];
    const lineWidth = Math.max(0.08, 1.4 / view.scale);
    const selColor = "#5ab0ff";

    // --- layer contents in layer order ------------------------------------------------------
    const renderLayer = (layerId: string): SceneChild => {
      if (hidden.has(layerId)) return null;
      const lk = locked.has(layerId);
      return scene.Group({ key: layerId, listening: !lk }, [
        content.zones
          .filter((z) => z.layerId === layerId)
          .map((z) => {
            const patch = patches?.get(z.id);
            // Hide if visible === false
            if (patch?.visible === false) return null;
            // Apply patches to zone dimensions
            const zx = patch?.x ?? z.x;
            const zy = patch?.y ?? z.y;
            const zw = patch?.w ?? z.w;
            const zh = patch?.h ?? z.h;
            const common = {
              id: z.id,
              fill: ZONE_PAINT[z.tone],
              opacity: 0.28,
              stroke: selected.has(z.id) ? selColor : ZONE_PAINT[z.tone],
              strokeWidth: selected.has(z.id) ? lineWidth * 2 : lineWidth,
              strokeScaleEnabled: false,
              draggable: canDrag(z.layerId),
              onMouseDown: click(z.id),
              onTap: click(z.id),
              onDragStart: (e: Konva.KonvaEventObject<DragEvent>) =>
                startDrag(z.id, { x: zx, y: zy }, e.evt),
              onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => moveDrag(e.target, false),
              onDragEnd: endDrag,
              onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
                const n = e.target;
                const w = Math.max(0.5, z.w * n.scaleX());
                const h = Math.max(0.5, z.h * n.scaleY());
                n.scale({ x: 1, y: 1 });
                const tx = z.shape === "rect" ? n.x() : n.x() - w / 2;
                const ty = z.shape === "rect" ? n.y() : n.y() - h / 2;
                props.onResizeZone(z.id, { x: tx, y: ty, w, h });
              },
            };
            return z.shape === "rect"
              ? scene.Rect({ key: z.id, ...common, height: zh, width: zw, x: zx, y: zy })
              : scene.Ellipse({
                  key: z.id,
                  ...common,
                  radiusX: zw / 2,
                  radiusY: zh / 2,
                  x: zx + zw / 2,
                  y: zy + zh / 2,
                  onDragStart: (e) => startDrag(z.id, { x: zx + zw / 2, y: zy + zh / 2 }, e.evt),
                });
          }),
        content.zones
          .filter((z) => {
            if (z.layerId !== layerId) return false;
            const patch = patches?.get(z.id);
            if (patch?.visible === false) return false;
            const zlabel = patch?.label !== undefined ? patch.label : z.label;
            return !!zlabel;
          })
          .map((z) => {
            const patch = patches?.get(z.id);
            const zx = patch?.x ?? z.x;
            const zy = patch?.y ?? z.y;
            const zlabel = patch?.label !== undefined ? patch.label : z.label;
            return scene.Text({
              key: `${z.id}-label`,
              fill: "#ffffff",
              fontFamily: "Barlow, sans-serif",
              fontSize: r * 0.75,
              fontStyle: "600",
              listening: false,
              text: zlabel ?? "",
              x: zx + 0.3,
              y: zy + 0.3,
            });
          }),
        content.equipment
          .filter((x) => {
            if (x.layerId !== layerId) return false;
            const patch = patches?.get(x.id);
            return patch?.visible !== false;
          })
          .map((x) => {
            const p = pos(x.id, x);
            const c = EQUIPMENT_PAINT[x.kind];
            const sel = selected.has(x.id);
            return scene.Group(
              {
                key: x.id,
                draggable: canDrag(x.layerId),
                rotation: x.rotation,
                x: p.x,
                y: p.y,
                onDragEnd: endDrag,
                onDragMove: (e) => moveDrag(e.target, false),
                onDragStart: (e) => startDrag(x.id, p, e.evt),
                onMouseDown: click(x.id),
                onTap: click(x.id),
              },
              [
                x.kind === "goal" || x.kind === "mini_goal"
                  ? scene.Rect({
                      height: x.kind === "goal" ? 3 : 1.6,
                      offsetX: 0.4,
                      offsetY: x.kind === "goal" ? 1.5 : 0.8,
                      stroke: sel ? selColor : c,
                      strokeWidth: 0.2,
                      width: 0.8,
                    })
                  : x.kind === "ladder"
                    ? scene.Rect({
                        height: 0.7,
                        offsetX: 1.5,
                        offsetY: 0.35,
                        stroke: sel ? selColor : c,
                        strokeWidth: 0.12,
                        width: 3,
                      })
                    : x.kind === "pole" || x.kind === "mannequin"
                      ? scene.Rect({
                          cornerRadius: 0.2,
                          fill: c,
                          height: r * 1.4,
                          offsetX: r * 0.25,
                          offsetY: r * 0.7,
                          stroke: sel ? selColor : "#1a1a1a",
                          strokeWidth: 0.06,
                          width: r * 0.5,
                        })
                      : x.kind === "ball"
                        ? scene.Circle({
                            fill: c,
                            radius: r * 0.4,
                            stroke: sel ? selColor : "#1a1a1a",
                            strokeWidth: 0.06,
                          })
                        : x.kind === "disc"
                          ? scene.Circle({
                              fill: c,
                              radius: r * 0.35,
                              stroke: sel ? selColor : "#1a1a1a",
                              strokeWidth: 0.05,
                            })
                          : x.kind === "cone" && props.surfaceStyle === "realistic"
                            ? // A real cone: shadow, wide base rim, tapered body, a light band near the top.
                              scene.Group({}, [
                                scene.Circle({
                                  fill: CONE_PAINT.shadow,
                                  radius: r * 0.55,
                                  x: r * 0.12,
                                  y: r * 0.42,
                                }),
                                scene.Line({
                                  closed: true,
                                  fill: CONE_PAINT.rim,
                                  points: [
                                    -r * 0.55,
                                    r * 0.35,
                                    r * 0.55,
                                    r * 0.35,
                                    r * 0.48,
                                    r * 0.48,
                                    -r * 0.48,
                                    r * 0.48,
                                  ],
                                  stroke: sel ? selColor : "#1a1a1a",
                                  strokeWidth: 0.04,
                                }),
                                scene.Line({
                                  closed: true,
                                  fill: c,
                                  points: [
                                    -r * 0.12,
                                    -r * 0.6,
                                    r * 0.12,
                                    -r * 0.6,
                                    r * 0.42,
                                    r * 0.36,
                                    -r * 0.42,
                                    r * 0.36,
                                  ],
                                  stroke: sel ? selColor : "#1a1a1a",
                                  strokeWidth: 0.05,
                                }),
                                scene.Line({
                                  closed: true,
                                  fill: CONE_PAINT.rim,
                                  points: [
                                    -r * 0.2,
                                    -r * 0.3,
                                    r * 0.2,
                                    -r * 0.3,
                                    r * 0.25,
                                    -r * 0.15,
                                    -r * 0.25,
                                    -r * 0.15,
                                  ],
                                }),
                              ])
                            : scene.RegularPolygon({
                                fill: c,
                                radius: r * 0.6,
                                sides: 3,
                                stroke: sel ? selColor : "#1a1a1a",
                                strokeWidth: 0.06,
                              }),
              ],
            );
          }),
        content.arrows
          .filter((a) => a.layerId === layerId)
          .map((a) => {
            const future = a.appearsAt > props.keyframe;
            if (future && props.playing) return null;
            const paint = ARROW_PAINT[a.type];
            const curved =
              props.surfaceStyle === "realistic" &&
              (a.type === "pass" || a.type === "run") &&
              a.points.length === 4 &&
              (a.style ?? "arrow") === "arrow";
            const pts =
              a.type === "dribble"
                ? wavyPoints(a.points, 0.35, 1.2)
                : curved
                  ? bendPoints(a.points)
                  : [...a.points];
            const sel = selected.has(a.id);
            const style = a.style ?? "arrow";
            const isFreehand = style === "freehand";
            const isLine = style === "line";
            // The label sits at the middle of the arrow's first and last points.
            const first = { x: a.points[0] ?? 0, y: a.points[1] ?? 0 };
            const last = {
              x: a.points[a.points.length - 2] ?? 0,
              y: a.points[a.points.length - 1] ?? 0,
            };

            return scene.Group(
              {
                key: a.id,
                id: a.id,
                draggable: canDrag(a.layerId),
                opacity: future ? 0.35 : 1,
                onDragEnd: (e) => {
                  const dx = e.target.x();
                  const dy = e.target.y();
                  e.target.position({ x: 0, y: 0 });
                  if (dx || dy) {
                    props.onTranslate([a.id], dx, dy, "move");
                    props.onTranslate([a.id], 0, 0, "end");
                  }
                },
                onMouseDown: click(a.id),
                onTap: click(a.id),
              },
              [
                isFreehand
                  ? scene.Line({
                      dash: paint.dash ?? undefined,
                      lineCap: "round",
                      lineJoin: "round",
                      listening: false,
                      points: pts,
                      stroke: sel ? selColor : paint.color,
                      strokeWidth: paint.width,
                      tension: 0.4,
                    })
                  : isLine
                    ? scene.Line({
                        lineCap: "round",
                        listening: false,
                        points: pts,
                        stroke: sel ? selColor : paint.color,
                        strokeWidth: paint.width,
                      })
                    : scene.Arrow({
                        dash: paint.dash ?? undefined,
                        fill: sel ? selColor : paint.color,
                        hitStrokeWidth: 1.2,
                        lineCap: "round",
                        lineJoin: "round",
                        pointerLength: 0.9,
                        pointerWidth: 0.8,
                        points: pts,
                        stroke: sel ? selColor : paint.color,
                        strokeWidth: paint.width,
                        tension: curved ? 0.5 : 0,
                      }),
                a.label
                  ? scene.Text({
                      fill: "#ffffff",
                      fontFamily: "Barlow, sans-serif",
                      fontSize: r * 0.7,
                      fontStyle: "600",
                      listening: false,
                      text: a.label,
                      x: (first.x + last.x) / 2 + 0.3,
                      y: (first.y + last.y) / 2 - r,
                    })
                  : null,
              ],
            );
          }),
        content.tokens
          .filter((t) => {
            if (t.layerId !== layerId) return false;
            const patch = patches?.get(t.id);
            return patch?.visible !== false;
          })
          .map((t) => {
            const p = pos(t.id, t);
            const paint = TOKEN_PAINT[t.kind];
            const sel = selected.has(t.id);
            const who = t.athleteId ? squad.get(t.athleteId) : undefined;
            const rr = t.kind === "ball" ? r * 0.45 : r;
            const text = t.number !== null ? String(t.number) : initials(t.label || t.role || "");
            const status =
              who?.availability === "unavailable" || who?.eligibility === "ineligible"
                ? STATUS_PAINT.unavailable
                : who?.availability === "doubtful" || who?.eligibility === "action_needed"
                  ? STATUS_PAINT.doubtful
                  : null;
            return scene.Group(
              {
                key: t.id,
                draggable: canDrag(t.layerId),
                x: p.x,
                y: p.y,
                onDragEnd: endDrag,
                onDragMove: (e) => moveDrag(e.target, t.kind !== "ball"),
                onDragStart: (e) => startDrag(t.id, p, e.evt),
                onMouseDown: click(t.id),
                onTap: click(t.id),
              },
              [
                sel
                  ? scene.Circle({
                      dash: [0.3, 0.2],
                      radius: rr * 1.45,
                      stroke: selColor,
                      strokeWidth: 0.14,
                    })
                  : null,
                status
                  ? scene.Circle({
                      dash: [0.35, 0.18],
                      radius: rr * 1.22,
                      stroke: status,
                      strokeWidth: 0.16,
                    })
                  : null,
                scene.Circle({
                  fill: paint.fill,
                  radius: rr,
                  shadowBlur: 0.4,
                  shadowColor: "#000",
                  shadowOffset:
                    props.surfaceStyle === "realistic"
                      ? { x: DEPTH.shadowOffset, y: DEPTH.shadowOffset }
                      : undefined,
                  shadowOpacity: 0.35,
                  stroke: paint.stroke,
                  strokeWidth: 0.07,
                }),
                props.surfaceStyle === "realistic"
                  ? // Depth: a soft highlight on the top of the token.
                    scene.Arc({
                      angle: 140,
                      fill: DEPTH.highlight,
                      innerRadius: rr * 0.55,
                      listening: false,
                      outerRadius: rr * 0.92,
                      rotation: 200,
                    })
                  : null,
                t.kind !== "ball" && text
                  ? scene.Text({
                      align: "center",
                      fill: paint.text,
                      fontFamily: "Barlow Condensed, Barlow, sans-serif",
                      fontSize: rr * 0.95,
                      fontStyle: "800",
                      height: rr * 2,
                      listening: false,
                      offsetX: rr,
                      offsetY: rr,
                      text,
                      verticalAlign: "middle",
                      width: rr * 2,
                    })
                  : null,
                t.kind !== "ball" && t.label
                  ? scene.Text({
                      align: "center",
                      fill: "#ffffff",
                      fontFamily: "Barlow, sans-serif",
                      fontSize: rr * 0.62,
                      fontStyle: "600",
                      listening: false,
                      offsetX: rr * 3,
                      shadowBlur: 0.3,
                      shadowColor: "#000",
                      shadowOpacity: 0.9,
                      text: t.label,
                      width: rr * 6,
                      y: rr * 1.25,
                    })
                  : null,
                status
                  ? scene.Group({ listening: false, x: rr * 0.8, y: -rr * 0.8 }, [
                      scene.Circle({
                        fill: status,
                        radius: rr * 0.42,
                        stroke: "#141612",
                        strokeWidth: 0.05,
                      }),
                      scene.Text({
                        align: "center",
                        fill: "#141612",
                        fontSize: rr * 0.6,
                        fontStyle: "800",
                        height: rr * 0.84,
                        offsetX: rr * 0.42,
                        offsetY: rr * 0.42,
                        text: "!",
                        verticalAlign: "middle",
                        width: rr * 0.84,
                      }),
                    ])
                  : null,
                who?.rsvp === "confirmed" || who?.rsvp === "pending"
                  ? scene.Circle({
                      fill:
                        who.rsvp === "confirmed"
                          ? STATUS_PAINT.rsvpConfirmed
                          : STATUS_PAINT.rsvpPending,
                      listening: false,
                      radius: rr * 0.26,
                      stroke: "#141612",
                      strokeWidth: 0.04,
                      x: -rr * 0.85,
                      y: -rr * 0.8,
                    })
                  : null,
              ],
            );
          }),
        content.notes
          .filter((n) => {
            if (n.layerId !== layerId) return false;
            const patch = patches?.get(n.id);
            return patch?.visible !== false;
          })
          .map((n) => {
            const sel = selected.has(n.id);
            const patch = patches?.get(n.id);
            const nx = patch?.x ?? n.x;
            const ny = patch?.y ?? n.y;
            const ntext = patch?.text ?? n.text;

            if (n.style === "marker") {
              // Marker: filled circle with label
              const markerRadius = r * 0.7;
              return scene.Group(
                {
                  key: n.id,
                  draggable: canDrag(n.layerId),
                  onDragEnd: endDrag,
                  onDragMove: (e) => moveDrag(e.target, false),
                  onDragStart: (e) => startDrag(n.id, { x: nx, y: ny }, e.evt),
                  onMouseDown: click(n.id),
                  onTap: click(n.id),
                  x: nx,
                  y: ny,
                },
                [
                  scene.Circle({
                    fill: sel ? "#5ab0ff" : "#c6f432",
                    radius: markerRadius,
                    stroke: sel ? "#5ab0ff" : "#141612",
                    strokeWidth: sel ? 0.12 : 0.08,
                  }),
                  scene.Text({
                    align: "center",
                    fill: "#141612",
                    fontFamily: "Barlow Condensed, Barlow, sans-serif",
                    fontSize: markerRadius * 0.9,
                    fontStyle: "800",
                    height: markerRadius * 2,
                    listening: false,
                    offsetX: markerRadius,
                    offsetY: markerRadius,
                    text: ntext,
                    verticalAlign: "middle",
                    width: markerRadius * 2,
                  }),
                ],
              );
            }

            return scene.Group(
              {
                key: n.id,
                draggable: canDrag(n.layerId),
                x: nx,
                y: ny,
                onDragEnd: endDrag,
                onDragMove: (e) => moveDrag(e.target, false),
                onDragStart: (e) => startDrag(n.id, { x: nx, y: ny }, e.evt),
                onMouseDown: click(n.id),
                onTap: click(n.id),
              },
              [
                scene.Text({
                  fill: "#ffffff",
                  fontFamily: "Barlow, sans-serif",
                  fontSize: r * 0.8,
                  fontStyle: "600",
                  padding: 0.2,
                  shadowBlur: 0.3,
                  shadowColor: "#000",
                  shadowOpacity: 0.9,
                  text: ntext,
                  textDecoration: sel ? "underline" : "",
                }),
              ],
            );
          }),
      ]);
    };

    // Stylised avatars on rostered tokens and placed props' images (row 12.25), layer by layer
    // so the order matches the canvas. HTML over the canvas: exports keep the plain token.
    const pictures: BoardPicture[] = [];
    for (const l of content.layers) {
      if (hidden.has(l.id)) continue;
      for (const tk of content.tokens) {
        if (tk.layerId !== l.id || tk.kind === "ball" || !tk.athleteId) continue;
        if (patches?.get(tk.id)?.visible === false) continue;
        const who = squad.get(tk.athleteId);
        if (!who?.avatarFileId) continue;
        const at = surfaceToScreen(view, pos(tk.id, tk));
        pictures.push({
          key: tk.id,
          fileId: who.avatarFileId,
          x: at.x,
          y: at.y,
          size: r * 1.8 * view.scale,
          shape: "round",
          alt: translate("console.studio.avatar.alt", { name: who.name }),
          badge: tk.number !== null ? String(tk.number) : null,
        });
      }
      for (const e of content.equipment) {
        if (e.layerId !== l.id || !e.prop) continue;
        if (patches?.get(e.id)?.visible === false) continue;
        const at = surfaceToScreen(view, pos(e.id, e));
        pictures.push({
          key: e.id,
          fileId: e.prop.imageFileId as Id<"file">,
          variant: "256",
          x: at.x,
          y: at.y,
          size: r * 1.7 * view.scale,
          shape: "square",
          alt: translate("console.studio.props.placedAlt", { name: e.prop.name }),
        });
      }
    }

    const cursor = panning
      ? draft?.kind === "pan"
        ? "grabbing"
        : "grab"
      : tool === "select"
        ? "default"
        : tool === "draw" || tool === "line" || tool === "marker" || tool === "measure"
          ? "crosshair"
          : "crosshair";

    const surfaceScene = useMemo(
      () => (props.surfaceStyle === "realistic" ? realisticSurface(content.surfaceId) : null),
      [props.surfaceStyle, content.surfaceId],
    );
    // --- the stage, driven imperatively (konva-scene.ts) --------------------------------------
    // Behind the elements: the realistic pitch (kept per surface, so it is never re-applied), or
    // the flat ground with its stripes and markings, and the formation slots while dragging.
    const backScene: SceneChild[] = [
      surfaceScene,
      props.surfaceStyle === "realistic"
        ? null
        : scene.Rect({
            fill: RUNOFF[s.ground],
            height: vb.h,
            name: "ground",
            width: vb.w,
            x: vb.x,
            y: vb.y,
          }),
      props.surfaceStyle === "realistic"
        ? null
        : scene.Rect({
            fill: ground.fill,
            height: s.field.h,
            name: "ground",
            width: s.field.w,
            x: s.field.x,
            y: s.field.y,
          }),
      s.ground === "grass" && props.surfaceStyle !== "realistic"
        ? Array.from({ length: 10 }, (_, i) =>
            i % 2
              ? scene.Rect({
                  key: i,
                  fill: ground.stripe,
                  height: s.field.h,
                  listening: false,
                  width: s.field.w / 10,
                  x: s.field.x + (i * s.field.w) / 10,
                  y: s.field.y,
                })
              : null,
          )
        : null,
      (props.surfaceStyle === "realistic" ? [] : s.markings).map((m, i) =>
        scene.Path({
          key: i,
          dash: m.dashed ? [0.6, 0.5] : undefined,
          data: markingPath(m),
          fill: "fill" in m && m.fill ? ground.line : undefined,
          listening: false,
          stroke: ground.line,
          strokeWidth: 0.12,
        }),
      ),
      drag.current && anchors.length
        ? anchors.map((a, i) =>
            scene.Circle({
              key: i,
              dash: [0.25, 0.25],
              listening: false,
              radius: r * 1.1,
              stroke: "rgba(255,255,255,0.45)",
              strokeWidth: 0.08,
              x: a.x,
              y: a.y,
            }),
          )
        : null,
    ];

    // The single selection's live metres readout (realistic pitch).
    const only = selection.length === 1 ? selection[0] : undefined;
    const readoutAt =
      props.surfaceStyle === "realistic" && only !== undefined ? positions.get(only) : undefined;

    // The elements, layer by layer, then the snapping guides, the draft being drawn, other
    // Coaches' cursors and selections, the AI cursors and the readout.
    const frontScene: SceneChild[] = [
      content.layers.map((l) => renderLayer(l.id)),
      guides.map((g, i) =>
        g.axis === "x"
          ? scene.Line({
              key: i,
              dash: [0.4, 0.3],
              listening: false,
              points: [g.value, vb.y, g.value, vb.y + vb.h],
              stroke: "#5ab0ff",
              strokeWidth: 0.08,
            })
          : scene.Line({
              key: i,
              dash: [0.4, 0.3],
              listening: false,
              points: [vb.x, g.value, vb.x + vb.w, g.value],
              stroke: "#5ab0ff",
              strokeWidth: 0.08,
            }),
      ),
      draft?.kind === "marquee"
        ? scene.Rect({
            dash: [0.3, 0.2],
            fill: "rgba(90,176,255,0.12)",
            height: draft.to.y - draft.from.y,
            listening: false,
            stroke: "#5ab0ff",
            strokeWidth: 0.08,
            width: draft.to.x - draft.from.x,
            x: draft.from.x,
            y: draft.from.y,
          })
        : null,
      draft?.kind === "arrow"
        ? scene.Arrow({
            dash: ARROW_PAINT[draft.type].dash ?? undefined,
            fill: ARROW_PAINT[draft.type].color,
            listening: false,
            opacity: 0.8,
            pointerLength: 0.9,
            pointerWidth: 0.8,
            points:
              draft.type === "dribble"
                ? wavyPoints([draft.from.x, draft.from.y, draft.to.x, draft.to.y], 0.35, 1.2)
                : [draft.from.x, draft.from.y, draft.to.x, draft.to.y],
            stroke: ARROW_PAINT[draft.type].color,
            strokeWidth: ARROW_PAINT[draft.type].width,
          })
        : null,
      draft?.kind === "zone"
        ? draft.shape === "rect"
          ? scene.Rect({
              dash: [0.3, 0.2],
              fill: "rgba(198,244,50,0.2)",
              height: draft.to.y - draft.from.y,
              listening: false,
              stroke: "#c6f432",
              strokeWidth: 0.1,
              width: draft.to.x - draft.from.x,
              x: draft.from.x,
              y: draft.from.y,
            })
          : scene.Ellipse({
              dash: [0.3, 0.2],
              fill: "rgba(198,244,50,0.2)",
              listening: false,
              radiusX: Math.abs(draft.to.x - draft.from.x) / 2,
              radiusY: Math.abs(draft.to.y - draft.from.y) / 2,
              stroke: "#c6f432",
              strokeWidth: 0.1,
              x: (draft.from.x + draft.to.x) / 2,
              y: (draft.from.y + draft.to.y) / 2,
            })
        : null,
      draft?.kind === "stroke" && draft.points.length >= 2
        ? scene.Line({
            lineCap: "round",
            lineJoin: "round",
            listening: false,
            opacity: 0.8,
            points: draft.points.flatMap((p) => [p.x, p.y]),
            stroke: ARROW_PAINT.run.color,
            strokeWidth: ARROW_PAINT.run.width,
            tension: 0.4,
          })
        : null,
      draft?.kind === "line"
        ? scene.Line({
            lineCap: "round",
            listening: false,
            opacity: 0.8,
            points: [draft.from.x, draft.from.y, draft.to.x, draft.to.y],
            stroke: ARROW_PAINT.pass.color,
            strokeWidth: ARROW_PAINT.pass.width,
          })
        : null,
      draft?.kind === "measure"
        ? [
            scene.Line({
              dash: [0.3, 0.2],
              lineCap: "round",
              listening: false,
              points: [draft.from.x, draft.from.y, draft.to.x, draft.to.y],
              stroke: "#ffffff",
              strokeWidth: 0.15,
            }),
            scene.Label(
              {
                x: (draft.from.x + draft.to.x) / 2,
                y: (draft.from.y + draft.to.y) / 2,
                offsetY: 12 / view.scale,
              },
              [
                scene.Tag({
                  cornerRadius: 4 / view.scale,
                  fill: "rgba(0,0,0,0.75)",
                  scaleX: 1 / view.scale,
                  scaleY: 1 / view.scale,
                }),
                scene.Text({
                  fill: "#ffffff",
                  fontSize: 12,
                  fontStyle: "bold",
                  padding: 4,
                  scaleX: 1 / view.scale,
                  scaleY: 1 / view.scale,
                  text: formatMetres(measureMetres(draft.from, draft.to)),
                }),
              ],
            ),
          ]
        : null,
      (props.remote ?? []).map((peer) =>
        scene.Group({ key: peer.key, listening: false }, [
          peer.selection.map((id) => {
            const at = positions.get(id);
            return at
              ? scene.Circle({
                  key: id,
                  dash: [0.3, 0.2],
                  radius: r * 1.45,
                  stroke: peer.colour,
                  strokeWidth: 2 / view.scale,
                  x: at.x,
                  y: at.y,
                })
              : null;
          }),
          peer.cursor
            ? scene.Group({ x: peer.cursor.x, y: peer.cursor.y }, [
                scene.Line({
                  closed: true,
                  fill: peer.colour,
                  points: [0, 0, 0, 16, 4.5, 12, 11, 12].map((v) => v / view.scale),
                  stroke: "#ffffff",
                  strokeWidth: 1 / view.scale,
                }),
                scene.Label({ x: 12 / view.scale, y: 12 / view.scale }, [
                  scene.Tag({ cornerRadius: 3 / view.scale, fill: peer.colour }),
                  scene.Text({
                    fill: "#ffffff",
                    fontSize: 11 / view.scale,
                    fontStyle: "bold",
                    padding: 3 / view.scale,
                    text: peer.name,
                  }),
                ]),
              ])
            : null,
        ]),
      ),
      (props.aiCursors ?? []).map((ai) =>
        scene.Group({ key: `ai-${ai.key}`, listening: false }, [
          ai.drafting.map((id) => {
            const at = positions.get(id);
            return at
              ? scene.Circle({
                  key: id,
                  dash: [0.25, 0.2],
                  fill: AI_CURSOR_PAINT.drafting,
                  radius: r * 1.5,
                  stroke: AI_CURSOR_PAINT.fill,
                  strokeWidth: 2 / view.scale,
                  x: at.x,
                  y: at.y,
                })
              : null;
          }),
          ai.cursor
            ? scene.Group({ x: ai.cursor.x, y: ai.cursor.y }, [
                // The AI mark's slanted speed bars beside a lime pointer.
                scene.Line({
                  closed: true,
                  fill: AI_CURSOR_PAINT.fill,
                  points: [0, 0, 0, 16, 4.5, 12, 11, 12].map((v) => v / view.scale),
                  stroke: AI_CURSOR_PAINT.outline,
                  strokeWidth: 1 / view.scale,
                }),
                AI_SPEED_BARS.map(([x, y, w], i) =>
                  scene.Line({
                    key: i,
                    lineCap: "round",
                    points: [x + 14, y + 2, x + 14 + w * 0.6, y + 2 - 1.2].map(
                      (v) => v / view.scale,
                    ),
                    stroke: AI_CURSOR_PAINT.fill,
                    strokeWidth: 2 / view.scale,
                  }),
                ),
                scene.Label({ x: 14 / view.scale, y: 18 / view.scale }, [
                  scene.Tag({
                    cornerRadius: 3 / view.scale,
                    fill: AI_CURSOR_PAINT.fill,
                    stroke: AI_CURSOR_PAINT.outline,
                    strokeWidth: 0.5 / view.scale,
                  }),
                  scene.Text({
                    fill: AI_CURSOR_PAINT.labelText,
                    fontSize: 11 / view.scale,
                    fontStyle: "bold",
                    padding: 3 / view.scale,
                    text: ai.label,
                  }),
                ]),
              ])
            : null,
        ]),
      ),
      readoutAt
        ? scene.Label({ listening: false, x: readoutAt.x, y: readoutAt.y - r * 1.9 }, [
            scene.Tag({
              cornerRadius: 4 / view.scale,
              fill: SELECTION_PAINT.readoutBg,
              pointerDirection: "down",
              pointerHeight: 4 / view.scale,
              pointerWidth: 8 / view.scale,
            }),
            scene.Text({
              fill: SELECTION_PAINT.readoutText,
              fontSize: 11 / view.scale,
              padding: 3 / view.scale,
              text: `x ${readoutAt.x.toFixed(1)} m · y ${readoutAt.y.toFixed(1)} m`,
            }),
          ])
        : null,
    ];

    // Stage pointer handling (right-click and long-press menus, drafts, pan, wheel zoom).
    const stageHandlers: SceneHandlers = {
      onContextMenu: (e) => {
        e.evt.preventDefault();
        if (panning || readOnly || !props.onContextMenu) return;
        const pointerPos = stageRef.current?.getPointerPosition() ?? null;
        const target = resolveMenuTarget(pointerPos);
        if (!target) return;
        props.onContextMenu(target, { x: e.evt.clientX, y: e.evt.clientY });
      },
      onMouseDown: onDown,
      onMouseLeave: () => {
        props.onPointer?.(null);
        cancelLongPress();
        if (draft?.kind === "pan") setDraft(null);
      },
      onMouseMove: onMove,
      onMouseUp: onUp,
      onTouchEnd: (e) => {
        onUp(e);
        cancelLongPress();
      },
      onTouchMove: (e) => {
        onMove(e);
        // Cancel long-press if moved > 8px
        const touch = e.evt.touches[0];
        if (longPressStart.current && touch) {
          const dx = touch.clientX - longPressStart.current.x;
          const dy = touch.clientY - longPressStart.current.y;
          if (Math.sqrt(dx * dx + dy * dy) > 8) {
            cancelLongPress();
          }
        }
      },
      onTouchStart: (e) => {
        onDown(e);
        // Start long-press timer on first touch only
        const touch = e.evt.touches[0];
        if (e.evt.touches.length === 1 && touch) {
          startLongPress(touch.clientX, touch.clientY);
        } else {
          cancelLongPress();
        }
      },
      onWheel,
    };

    // The stage, its two layers (ground behind, elements in front) and the zone transformer are
    // made once; every render then brings the scene in line with the board (konva-scene.ts).
    useLayoutEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const stage = new Stage({ container: host, eventBatchFunc: batchInput });
      const back = new Layer();
      const front = new Layer();
      const backView = new Group();
      const frontView = new Group();
      const transformer = new Transformer({
        ignoreStroke: true,
        rotateEnabled: false,
        anchorSize: 8,
        borderStroke: "#5ab0ff",
        anchorStroke: "#5ab0ff",
      });
      back.add(backView);
      front.add(frontView, transformer);
      stage.add(back, front);
      stageRef.current = stage;
      trRef.current = transformer;
      viewsRef.current = { back: backView, front: frontView };
      return () => {
        clearScene(backView);
        clearScene(frontView);
        stage.off(SCENE_EVENTS);
        stage.destroy();
        stageRef.current = null;
        trRef.current = null;
        viewsRef.current = null;
        stageHandlersRef.current = {};
      };
    }, []);
    useLayoutEffect(() => {
      const stage = stageRef.current;
      const views = viewsRef.current;
      if (!stage || !views) return;
      stage.size({ width: size.w, height: size.h });
      applyProps(stage, stageHandlers, stageHandlersRef.current);
      stageHandlersRef.current = stageHandlers;
      const placed = { scaleX: view.scale, scaleY: view.scale, x: view.x, y: view.y };
      views.back.setAttrs(placed);
      views.front.setAttrs(placed);
      syncChildren(views.back, backScene);
      syncChildren(views.front, frontScene);
    });

    return (
      <div
        ref={wrapRef}
        aria-label={translate("console.studio.canvas.label")}
        className="absolute inset-0 overflow-hidden rounded-xl bg-[#1d3b2a] select-none outline-none focus-visible:ring-2 focus-visible:ring-focus"
        role="application"
        style={{ cursor }}
        // The board takes keyboard focus (its tool keys, Shift+F10 menu): the context menu
        // hands focus back here when it closes.
        tabIndex={0}
      >
        <div ref={hostRef} />
        <BoardPictures pictures={pictures} />
        {props.pins?.length ? (
          // Pins sit on board coordinates, which are physical (the canvas is never mirrored).
          <div className="pointer-events-none absolute inset-0" dir="ltr">
            {props.pins.map((p) => {
              // An orphan thread's pin is gone (its element was removed): the thread says so.
              if (p.orphan) return null;
              const at = surfaceToScreen(view, p.at);
              if (at.x < 0 || at.y < 0 || at.x > size.w || at.y > size.h) return null;
              return (
                <button
                  key={p.id}
                  aria-label={translate("console.studio.comments.pinLabel", {
                    n: p.letter,
                    author: p.author,
                  })}
                  className={
                    "pointer-events-auto absolute flex size-7 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none border-2 border-white type-caption font-bold shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " + // rtl-physical: a map pin's point is a physical corner of the board
                    (p.resolved
                      ? "bg-surface-secondary text-muted"
                      : "bg-accent text-accent-foreground")
                  }
                  style={{ left: at.x, top: at.y }} // rtl-physical: board coordinates are physical
                  type="button"
                  onClick={() => props.onPin?.(p.id)}
                >
                  <span className="type-data">{p.letter}</span>
                  {p.attached ? null : (
                    <span className="sr-only">{translate("console.studio.comments.detached")}</span>
                  )}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  },
);

/**
 * A pass or run arrow on the realistic pitch bends gently (8 % of its length, to the left of
 * travel): three points for Konva's tension curve. Same start and end as the straight arrow.
 */
function bendPoints(p: readonly number[]): number[] {
  const [x1, y1, x2, y2] = p as [number, number, number, number];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const k = len * 0.08;
  return [x1, y1, (x1 + x2) / 2 - (dy / len) * k, (y1 + y2) / 2 + (dx / len) * k, x2, y2];
}
