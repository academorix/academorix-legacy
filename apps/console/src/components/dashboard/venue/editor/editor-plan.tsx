import {
  addBuilding,
  addGate,
  addPath,
  corners,
  GRID,
  HANDLES,
  moveBuilding,
  moveSpace,
  nearestEdge,
  nextBuildingId,
  nextGateId,
  nextPathId,
  planDrawing,
  removeBuilding,
  removeGate,
  removePath,
  removeSpace,
  resizeRectByHandle,
  rotateSpace,
  rotationFromPointer,
  setBuildingRect,
  setSpaceRect,
  snapPoint,
  snapRect,
  withParts,
  type Guide,
  type Handle,
  type Rect,
  type Vec2,
  type VenueModel,
} from "@academorix/venue";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";

import { marks } from "../venue-plan";
import type { CalibrationPoints, EditorTool, Selection, Underlay } from "./types";
import "../venue-plan.css";

/*
 * The editor's plan: the venue flat and to scale, drawn from the same model and the same markings as the Plan
 * and the 3D scene, with the editing on top (E1, E3, E4). Pointer: choose, drag to move, the eight handles to
 * resize, the turn handle, wheel to zoom, drag on empty ground to pan. Keyboard: arrows nudge 0.5 m (Shift
 * 0.1 m), Delete removes, + and - zoom. Guides from snapping are drawn while dragging. The drawing of a real
 * place never mirrors in Arabic (W11), hence `dir="ltr"`: the physical directions in this file are the plan's
 * own (x right, y down). Every space is a button for the keyboard; the handles are pointer-only and the aside
 * carries the same numbers typed in metres.
 */

export interface EditorPlanApi {
  zoomBy(factor: number): void;
  fit(): void;
  /** The plan point at the centre of what is on screen. */
  centre(): Vec2;
}

export interface EditorPlanProps {
  model: VenueModel;
  level: number;
  tool: EditorTool;
  onTool(tool: EditorTool): void;
  selection: Selection;
  onSelect(s: Selection): void;
  hovered: string | null;
  onHover(id: string | null): void;
  snap: boolean;
  commit(next: VenueModel, coalesce?: string): void;
  /** A kind dropped from the library at this plan point. */
  onDropKind(kindKey: string, at: Vec2): void;
  underlay: Underlay | null;
  onUnderlay(u: Underlay): void;
  /** Dragging moves the underlay instead of panning. */
  aligning: boolean;
  /** Marking two points on the underlay to set its scale. */
  calibration: { points: CalibrationPoints; onPoint(p: Vec2): void } | null;
  ariaLabel: string;
  labelOf(id: string): string;
  buildingLabel(name: string, levels: number): string;
  api: Ref<EditorPlanApi>;
}

export const LIBRARY_DRAG_TYPE = "application/x-academorix-venue-kind";

const MIN_PPM = 0.4;
const MAX_PPM = 240;
const DRAG_PX = 3;
const f2 = (v: number) => Math.round(v * 100) / 100;
const clampPpm = (v: number) => Math.min(MAX_PPM, Math.max(MIN_PPM, v));

type Drag =
  | { type: "pan"; px: number; py: number; cx: number; cy: number }
  | { type: "underlay"; start: Vec2; at: Vec2 }
  | {
      type: "move";
      what: "space" | "building";
      id: string;
      start: Vec2;
      base: VenueModel;
      px: number;
      py: number;
      active: boolean;
    }
  | { type: "resize"; what: "space" | "building"; id: string; handle: Handle; base: VenueModel }
  | { type: "rotate"; id: string; base: VenueModel }
  | { type: "draw"; a: Vec2; b: Vec2 };

const CURSOR: Record<Handle, string> = {
  n: "cursor-ns-resize",
  s: "cursor-ns-resize",
  e: "cursor-ew-resize",
  w: "cursor-ew-resize",
  ne: "cursor-nesw-resize",
  sw: "cursor-nesw-resize",
  nw: "cursor-nwse-resize",
  se: "cursor-nwse-resize",
};

const rotatePoint = (p: Vec2, rotation: number): Vec2 => {
  const a = (rotation * Math.PI) / 180;
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};

const normRect = (a: Vec2, b: Vec2): Rect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.abs(a[0] - b[0]),
  Math.abs(a[1] - b[1]),
];

export function EditorPlan(p: EditorPlanProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [cam, setCam] = useState({ cx: 50, cy: 30, ppm: 8 });
  const camRef = useRef(cam);
  camRef.current = cam;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);

  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<VenueModel | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [drawing, setDrawing] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [pathPoints, setPathPoints] = useState<Vec2[]>([]);
  const [pointer, setPointer] = useState<Vec2 | null>(null);

  const model = preview ?? p.model;
  const { ppm } = cam;

  // --- size and camera ---------------------------------------------------------------------------
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const read = () => {
      const next = { w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) };
      sizeRef.current = next;
      setSize(next);
      setReady(true);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const o = p.model.plot.outline;
    const xs = o.map((q) => q[0]);
    const ys = o.map((q) => q[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const s = sizeRef.current;
    const ppmFit = clampPpm(Math.min(s.w / (x1 - x0 + 8), s.h / (y1 - y0 + 8)));
    setCam({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ppm: ppmFit });
  }, [p.model.plot.outline]);

  useLayoutEffect(() => {
    if (!ready || fitted.current) return;
    fitted.current = true;
    fit();
  }, [ready, fit]);

  const zoomAt = useCallback((factor: number, at?: { x: number; y: number }) => {
    const c = camRef.current;
    const s = sizeRef.current;
    const next = clampPpm(c.ppm * factor);
    const px = at?.x ?? s.w / 2;
    const py = at?.y ?? s.h / 2;
    // keep the plan point under (px, py) where it is
    const planX = (px - s.w / 2) / c.ppm + c.cx;
    const planY = (py - s.h / 2) / c.ppm + c.cy;
    setCam({ cx: planX - (px - s.w / 2) / next, cy: planY - (py - s.h / 2) / next, ppm: next });
  }, []);

  useImperativeHandle(
    p.api,
    () => ({
      zoomBy: (factor) => zoomAt(factor),
      fit,
      centre: () => [camRef.current.cx, camRef.current.cy],
    }),
    [zoomAt, fit],
  );

  // the wheel zooms without a modifier on a work surface (W8); a listener of our own so it can stop the page
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const toPlan = useCallback((clientX: number, clientY: number): Vec2 => {
    const r = svg.current!.getBoundingClientRect();
    const c = camRef.current;
    const s = sizeRef.current;
    return [
      (clientX - r.left - s.w / 2) / c.ppm + c.cx,
      (clientY - r.top - s.h / 2) / c.ppm + c.cy,
    ];
  }, []);
  const toScreen = (q: Vec2): Vec2 => [
    (q[0] - cam.cx) * ppm + size.w / 2,
    (q[1] - cam.cy) * ppm + size.h / 2,
  ];

  // --- what to draw ------------------------------------------------------------------------------
  const active = useMemo(() => planDrawing(model, p.level), [model, p.level]);
  const faint = useMemo(() => {
    const count = Math.max(1, ...model.buildings.map((b) => b.levels.length));
    const seen = new Set(active.spaces.map((s) => s.id));
    const out = [] as typeof active.spaces;
    for (let k = 0; k < count; k++) {
      if (k === p.level) continue;
      for (const s of planDrawing(model, k).spaces)
        if (!seen.has(s.id)) {
          seen.add(s.id);
          out.push(s);
        }
    }
    return out;
  }, [model, p.level, active]);

  const sel = p.selection;
  const selSpace = sel?.type === "space" ? model.spaces.find((s) => s.id === sel.id) : undefined;
  const selBuilding =
    sel?.type === "building" ? model.buildings.find((b) => b.id === sel.id) : undefined;

  // --- the pointer -------------------------------------------------------------------------------
  const snapOptions = (ignore: Iterable<string>, e: { altKey: boolean }) => ({
    ignore,
    level: p.level,
    grid: p.snap ? GRID : 0,
    off: !p.snap || e.altKey,
  });

  const finishPath = useCallback(
    (points: Vec2[]) => {
      const clean = points.filter(
        (q, i) => i === 0 || q[0] !== points[i - 1]![0] || q[1] !== points[i - 1]![1],
      );
      setPathPoints([]);
      if (clean.length >= 2) {
        const id = nextPathId(p.model);
        p.commit(addPath(p.model, clean, 3, { id }));
        p.onSelect({ type: "path", id });
      }
      p.onTool("select");
    },
    [p],
  );

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    svg.current?.setPointerCapture(e.pointerId);
    svg.current?.focus({ preventScroll: true });
    const raw = toPlan(e.clientX, e.clientY);
    const hit = (e.target as Element).closest<SVGElement>("[data-hit]")?.dataset.hit ?? null;
    // ids may hold ":" so only the first one splits the kind from the id
    const cut = hit ? hit.indexOf(":") : -1;
    const hitType = hit && cut > 0 ? hit.slice(0, cut) : null;
    const hitId = hit && cut > 0 ? hit.slice(cut + 1) : null;

    if (p.calibration) {
      p.calibration.onPoint(raw);
      return;
    }
    if (e.button === 1) {
      drag.current = { type: "pan", px: e.clientX, py: e.clientY, cx: cam.cx, cy: cam.cy };
      return;
    }
    if (p.tool === "building") {
      const a = snapPoint(model, raw, snapOptions([], e)).point;
      drag.current = { type: "draw", a, b: a };
      setDrawing({ a, b: a });
      return;
    }
    if (p.tool === "gate") {
      const near = nearestEdge(model, raw);
      if (near && near.distance * ppm < 48) {
        const id = nextGateId(model);
        const next = addGate(model, near.edge, near.at, 4, { id });
        if (next !== model) {
          p.commit(next);
          p.onSelect({ type: "gate", id });
        }
        p.onTool("select");
      }
      return;
    }
    if (p.tool === "path") {
      const pt = snapPoint(model, raw, snapOptions([], e)).point;
      setPathPoints((pts) => [...pts, pt]);
      return;
    }
    if (p.aligning && p.underlay) {
      drag.current = { type: "underlay", start: raw, at: p.underlay.at };
      return;
    }
    if (hitType === "handle" && hitId) {
      if (hitId === "rotate" && sel?.type === "space") {
        drag.current = { type: "rotate", id: sel.id, base: p.model };
        return;
      }
      if (sel && (sel.type === "space" || sel.type === "building")) {
        drag.current = {
          type: "resize",
          what: sel.type,
          id: sel.id,
          handle: hitId as Handle,
          base: p.model,
        };
        return;
      }
    }
    if ((hitType === "space" || hitType === "building") && hitId) {
      p.onSelect({ type: hitType, id: hitId });
      drag.current = {
        type: "move",
        what: hitType,
        id: hitId,
        start: raw,
        base: p.model,
        px: e.clientX,
        py: e.clientY,
        active: false,
      };
      return;
    }
    if ((hitType === "gate" || hitType === "path") && hitId) {
      p.onSelect({ type: hitType, id: hitId });
      return;
    }
    p.onSelect(null);
    drag.current = { type: "pan", px: e.clientX, py: e.clientY, cx: cam.cx, cy: cam.cy };
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const raw = toPlan(e.clientX, e.clientY);
    if (p.tool === "gate" || p.tool === "path" || p.calibration) setPointer(raw);
    const d = drag.current;
    if (!d) return;
    if (d.type === "pan") {
      setCam({
        ...camRef.current,
        cx: d.cx - (e.clientX - d.px) / camRef.current.ppm,
        cy: d.cy - (e.clientY - d.py) / camRef.current.ppm,
      });
      return;
    }
    if (d.type === "underlay" && p.underlay) {
      p.onUnderlay({
        ...p.underlay,
        at: [f2(d.at[0] + raw[0] - d.start[0]), f2(d.at[1] + raw[1] - d.start[1])],
      });
      return;
    }
    if (d.type === "draw") {
      const b = snapPoint(model, raw, snapOptions([], e));
      d.b = b.point;
      setDrawing({ a: d.a, b: b.point });
      setGuides(b.guides);
      return;
    }
    if (d.type === "move") {
      if (!d.active) {
        if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < DRAG_PX) return;
        d.active = true;
      }
      const dx = raw[0] - d.start[0];
      const dy = raw[1] - d.start[1];
      if (d.what === "space") {
        const s = d.base.spaces.find((x) => x.id === d.id);
        if (!s) return;
        const r = snapRect(
          d.base,
          [s.rect[0] + dx, s.rect[1] + dy, s.rect[2], s.rect[3]],
          s.rotation,
          snapOptions(withParts(d.base, d.id), e),
        );
        setGuides(r.guides);
        setPreview(moveSpace(d.base, d.id, [r.rect[0] - s.rect[0], r.rect[1] - s.rect[1]]));
      } else {
        const b = d.base.buildings.find((x) => x.id === d.id);
        if (!b) return;
        const inside = d.base.spaces.filter((s) => s.buildingId === d.id).map((s) => s.id);
        const r = snapRect(
          d.base,
          [b.rect[0] + dx, b.rect[1] + dy, b.rect[2], b.rect[3]],
          0,
          snapOptions(inside, e),
        );
        setGuides(r.guides);
        setPreview(moveBuilding(d.base, d.id, [r.rect[0] - b.rect[0], r.rect[1] - b.rect[1]]));
      }
      return;
    }
    if (d.type === "resize") {
      if (d.what === "space") {
        const s = d.base.spaces.find((x) => x.id === d.id);
        if (!s) return;
        const pt = snapPoint(d.base, raw, snapOptions(withParts(d.base, d.id), e));
        setGuides(pt.guides);
        setPreview(
          setSpaceRect(d.base, d.id, resizeRectByHandle(s.rect, s.rotation, d.handle, pt.point)),
        );
      } else {
        const b = d.base.buildings.find((x) => x.id === d.id);
        if (!b) return;
        const inside = d.base.spaces.filter((s) => s.buildingId === d.id).map((s) => s.id);
        const pt = snapPoint(d.base, raw, snapOptions(inside, e));
        setGuides(pt.guides);
        setPreview(
          setBuildingRect(d.base, d.id, resizeRectByHandle(b.rect, 0, d.handle, pt.point)),
        );
      }
      return;
    }
    if (d.type === "rotate") {
      const s = d.base.spaces.find((x) => x.id === d.id);
      if (!s) return;
      const c: Vec2 = [s.rect[0] + s.rect[2] / 2, s.rect[1] + s.rect[3] / 2];
      setPreview(rotateSpace(d.base, d.id, rotationFromPointer(c, raw, e.shiftKey ? 0 : 5)));
    }
  };

  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    svg.current?.releasePointerCapture(e.pointerId);
    const d = drag.current;
    drag.current = null;
    setGuides([]);
    if (!d) return;
    if (d.type === "draw") {
      setDrawing(null);
      const r = normRect(d.a, d.b);
      if (r[2] >= 2 && r[3] >= 2) {
        const id = nextBuildingId(p.model);
        p.commit(addBuilding(p.model, r, { id }));
        p.onSelect({ type: "building", id });
        p.onTool("select");
      }
      return;
    }
    if (preview && preview !== p.model) p.commit(preview);
    setPreview(null);
  };

  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const key = e.key;
    if (key === "Escape") {
      if (pathPoints.length || drawing || p.tool !== "select" || p.calibration) {
        e.preventDefault();
        setPathPoints([]);
        setDrawing(null);
        drag.current = null;
        p.onTool("select");
      }
      return;
    }
    if (key === "Enter" && p.tool === "path") {
      e.preventDefault();
      finishPath(pathPoints);
      return;
    }
    if (key === "+" || key === "=") {
      e.preventDefault();
      zoomAt(1.25);
      return;
    }
    if (key === "-" || key === "_") {
      e.preventDefault();
      zoomAt(0.8);
      return;
    }
    if (!sel && key.startsWith("Arrow")) {
      // nothing chosen: the arrows pan the plan (W8)
      e.preventDefault();
      const step = 60 / camRef.current.ppm;
      const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
      const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      setCam((c) => ({ ...c, cx: c.cx + dx, cy: c.cy + dy }));
      return;
    }
    if (!sel) return;
    if (key === "Delete" || key === "Backspace") {
      e.preventDefault();
      const next =
        sel.type === "space"
          ? removeSpace(p.model, sel.id)
          : sel.type === "building"
            ? removeBuilding(p.model, sel.id)
            : sel.type === "gate"
              ? removeGate(p.model, sel.id)
              : removePath(p.model, sel.id);
      p.commit(next);
      p.onSelect(null);
      return;
    }
    const arrow: Record<string, Vec2> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const dir = arrow[key];
    if (dir && (sel.type === "space" || sel.type === "building")) {
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.5;
      const by: Vec2 = [dir[0] * step, dir[1] * step];
      p.commit(
        sel.type === "space" ? moveSpace(p.model, sel.id, by) : moveBuilding(p.model, sel.id, by),
        `nudge:${sel.id}`,
      );
    }
  };

  const onDragOver = (e: DragEvent<SVGSVGElement>) => {
    if (e.dataTransfer.types.includes(LIBRARY_DRAG_TYPE)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };
  const onDrop = (e: DragEvent<SVGSVGElement>) => {
    const kind = e.dataTransfer.getData(LIBRARY_DRAG_TYPE);
    if (!kind) return;
    e.preventDefault();
    p.onDropKind(kind, toPlan(e.clientX, e.clientY));
  };

  // --- drawing -----------------------------------------------------------------------------------
  const groupTransform = `translate(${size.w / 2 - cam.cx * ppm} ${size.h / 2 - cam.cy * ppm}) scale(${ppm})`;
  const px = 1 / ppm;
  const u = p.underlay;
  const dxfPath = useMemo(
    () =>
      u?.kind === "dxf" && u.segments
        ? u.segments.map((s) => `M${f2(s[0])} ${f2(s[1])}L${f2(s[2])} ${f2(s[3])}`).join("")
        : "",
    [u?.kind, u?.segments],
  );
  const nearGate = p.tool === "gate" && pointer ? nearestEdge(model, pointer) : null;

  const handleSet = (rect: Rect, rotation: number, withTurn: boolean) => {
    const c: Vec2 = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
    const hw = rect[2] / 2;
    const hd = rect[3] / 2;
    const local: Record<Handle, Vec2> = {
      nw: [-hw, -hd],
      n: [0, -hd],
      ne: [hw, -hd],
      e: [hw, 0],
      se: [hw, hd],
      s: [0, hd],
      sw: [-hw, hd],
      w: [-hw, 0],
    };
    const at = (q: Vec2): Vec2 => {
      const r = rotatePoint(q, rotation);
      return toScreen([c[0] + r[0], c[1] + r[1]]);
    };
    const handles = HANDLES.map((h) => ({ h, at: at(local[h]) }));
    const turnTop = at([0, -hd]);
    const turn = withTurn ? rotatePoint([0, -hd - 28 / ppm], rotation) : null;
    const turnAt = turn ? toScreen([c[0] + turn[0], c[1] + turn[1]]) : null;
    return { handles, turnTop, turnAt };
  };
  const handles = selSpace
    ? handleSet(selSpace.rect, selSpace.rotation, !selSpace.buildingId)
    : selBuilding
      ? handleSet(selBuilding.rect, 0, false)
      : null;

  const cursor =
    p.calibration || p.tool !== "select"
      ? "cursor-crosshair"
      : p.aligning
        ? "cursor-move"
        : "cursor-default";

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden" dir="ltr">
      <svg
        ref={svg}
        aria-label={p.ariaLabel}
        className={`venue-plan h-full w-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-focus ${cursor}`}
        data-testid="editor-plan"
        role="group"
        tabIndex={0}
        viewBox={`0 0 ${size.w} ${size.h}`}
        onDoubleClick={() => p.tool === "path" && finishPath(pathPoints)}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onKeyDown={onKeyDown}
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <g transform={groupTransform}>
          {/* the tracing underlay: a picture or a CAD drawing, kept in this session only */}
          {u?.visible && u.kind === "image" && u.src && u.pixels ? (
            <image
              aria-hidden
              height={u.pixels[1] * u.scale}
              href={u.src}
              opacity={u.opacity}
              preserveAspectRatio="none"
              width={u.pixels[0] * u.scale}
              x={u.at[0]}
              y={u.at[1]}
            />
          ) : null}
          {u?.visible && u.kind === "dxf" && u.segments ? (
            <g opacity={u.opacity} transform={`translate(${u.at[0]} ${u.at[1]}) scale(${u.scale})`}>
              <path
                className="fill-none stroke-muted [vector-effect:non-scaling-stroke]"
                d={dxfPath}
                strokeWidth={1}
              />
            </g>
          ) : null}

          <polygon
            className="venue-plan__plot"
            points={active.outline.map((q) => q.join(",")).join(" ")}
            style={{ fillOpacity: u?.visible ? 0.55 : 1 }}
          />
          {active.paths.map((path) => (
            <g key={path.id}>
              {sel?.type === "path" && sel.id === path.id ? (
                <polyline
                  className="fill-none stroke-accent"
                  points={path.points.map((q) => q.join(",")).join(" ")}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={path.width + 0.8}
                />
              ) : null}
              <polyline
                className="venue-plan__path"
                points={path.points.map((q) => q.join(",")).join(" ")}
                strokeWidth={path.width}
              />
              <polyline
                className="cursor-pointer fill-none stroke-transparent"
                data-hit={`path:${path.id}`}
                points={path.points.map((q) => q.join(",")).join(" ")}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={Math.max(path.width, 12 * px)}
              />
            </g>
          ))}
          {active.buildings.map((b) => {
            const isSel = sel?.type === "building" && sel.id === b.id;
            return (
              <rect
                key={b.id}
                className={`venue-plan__building ${isSel ? "stroke-accent" : ""}`}
                data-hit={`building:${b.id}`}
                height={b.rect[3]}
                style={isSel ? { strokeOpacity: 1, strokeWidth: 2 } : undefined}
                width={b.rect[2]}
                x={b.rect[0]}
                y={b.rect[1]}
              />
            );
          })}

          {/* the spaces of the other floors, faint and not touchable */}
          {faint.map((s) => (
            <g key={s.id} aria-hidden opacity={0.22} pointerEvents="none" transform={s.transform}>
              <rect
                className="venue-plan__ground"
                height={s.rect[3]}
                rx={0.6}
                style={{ fill: s.part ? "transparent" : s.tint }}
                width={s.rect[2]}
              />
              {marks(s.marks)}
            </g>
          ))}

          {active.spaces.map((s) => {
            const isSel = sel?.type === "space" && sel.id === s.id;
            const hov = p.hovered === s.id;
            return (
              <g
                key={s.id}
                aria-current={isSel ? "true" : undefined}
                aria-label={p.labelOf(s.id)}
                className="venue-plan__space"
                data-hit={`space:${s.id}`}
                data-hovered={hov || undefined}
                data-part={s.part || undefined}
                data-selected={isSel || undefined}
                // a canvas shape for the keyboard: the list beside the plan is its twin
                role="button"
                tabIndex={0}
                transform={s.transform}
                onBlur={() => p.onHover(null)}
                onFocus={() => p.onHover(s.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    p.onSelect({ type: "space", id: s.id });
                  }
                }}
                onPointerEnter={() => p.onHover(s.id)}
                onPointerLeave={() => p.onHover(null)}
              >
                <rect
                  className="venue-plan__ground"
                  height={s.rect[3]}
                  rx={0.6}
                  style={{ fill: s.part ? "transparent" : s.tint }}
                  width={s.rect[2]}
                />
                {marks(s.marks)}
                <rect className="venue-plan__ring" height={s.rect[3]} rx={0.6} width={s.rect[2]} />
              </g>
            );
          })}

          {active.gates.map((g) => {
            const isSel = sel?.type === "gate" && sel.id === g.id;
            return (
              <g key={g.id}>
                <line
                  className="venue-plan__gate"
                  style={isSel ? { strokeWidth: 7 } : undefined}
                  x1={g.a[0]}
                  x2={g.b[0]}
                  y1={g.a[1]}
                  y2={g.b[1]}
                />
                <line
                  className="cursor-pointer stroke-transparent [vector-effect:non-scaling-stroke]"
                  data-hit={`gate:${g.id}`}
                  strokeWidth={16}
                  x1={g.a[0]}
                  x2={g.b[0]}
                  y1={g.a[1]}
                  y2={g.b[1]}
                />
              </g>
            );
          })}

          {/* selection outline of a turned space */}
          {selSpace ? (
            <polygon
              className="pointer-events-none fill-none stroke-accent [vector-effect:non-scaling-stroke]"
              points={corners(selSpace.rect, selSpace.rotation)
                .map((q) => q.join(","))
                .join(" ")}
              strokeWidth={2}
            />
          ) : null}

          {/* what is being drawn */}
          {drawing ? (
            <rect
              className="pointer-events-none fill-accent/15 stroke-accent [vector-effect:non-scaling-stroke]"
              height={normRect(drawing.a, drawing.b)[3]}
              strokeDasharray="6 4"
              strokeWidth={2}
              width={normRect(drawing.a, drawing.b)[2]}
              x={normRect(drawing.a, drawing.b)[0]}
              y={normRect(drawing.a, drawing.b)[1]}
            />
          ) : null}
          {pathPoints.length ? (
            <polyline
              className="pointer-events-none fill-none stroke-accent [vector-effect:non-scaling-stroke]"
              points={[...pathPoints, ...(pointer ? [pointer] : [])]
                .map((q) => q.join(","))
                .join(" ")}
              strokeDasharray="6 4"
              strokeWidth={2}
            />
          ) : null}
          {nearGate && nearGate.distance * ppm < 48 ? (
            <circle
              className="pointer-events-none fill-accent"
              cx={nearGate.point[0]}
              cy={nearGate.point[1]}
              r={5 * px}
            />
          ) : null}

          {/* snapping guides */}
          {guides.map((g, i) => (
            <line
              key={i}
              className="pointer-events-none stroke-accent [vector-effect:non-scaling-stroke]"
              strokeDasharray="4 3"
              strokeWidth={1}
              x1={g.axis === "x" ? g.at : g.from}
              x2={g.axis === "x" ? g.at : g.to}
              y1={g.axis === "x" ? g.from : g.at}
              y2={g.axis === "x" ? g.to : g.at}
            />
          ))}

          {/* the two points marked to set the underlay's scale */}
          {p.calibration ? (
            <g className="pointer-events-none">
              {p.calibration.points.a && p.calibration.points.b ? (
                <line
                  className="stroke-accent [vector-effect:non-scaling-stroke]"
                  strokeWidth={2}
                  x1={p.calibration.points.a[0]}
                  x2={p.calibration.points.b[0]}
                  y1={p.calibration.points.a[1]}
                  y2={p.calibration.points.b[1]}
                />
              ) : null}
              {([p.calibration.points.a, p.calibration.points.b] as const).map((q, i) =>
                q ? (
                  <circle
                    key={i}
                    className="fill-accent stroke-surface"
                    cx={q[0]}
                    cy={q[1]}
                    r={5 * px}
                    strokeWidth={1.5 * px}
                  />
                ) : null,
              )}
            </g>
          ) : null}
        </g>

        {/* screen space: the names, then the handles (pointer only) */}
        <g aria-hidden className="pointer-events-none">
          {active.spaces
            .filter((s) => !s.part && !s.group && Math.min(s.rect[2], s.rect[3]) * ppm > 36)
            .map((s) => {
              const c = toScreen(s.centre);
              return (
                <text
                  key={s.id}
                  className="fill-foreground type-caption"
                  style={{
                    paintOrder: "stroke",
                    stroke: "var(--background)",
                    strokeWidth: 3,
                    strokeLinejoin: "round",
                  }}
                  textAnchor="middle"
                  x={c[0]}
                  y={c[1] + 4}
                >
                  {p.labelOf(s.id)}
                </text>
              );
            })}
          {active.buildings.map((b) => {
            const c = toScreen([b.rect[0], b.rect[1]]);
            return (
              <text
                key={b.id}
                className="fill-muted type-caption"
                style={{
                  paintOrder: "stroke",
                  stroke: "var(--background)",
                  strokeWidth: 3,
                  strokeLinejoin: "round",
                }}
                x={c[0] + 6}
                y={c[1] + 16}
              >
                {p.buildingLabel(b.name, b.levels)}
              </text>
            );
          })}
        </g>
        {handles ? (
          <g>
            {handles.turnAt ? (
              <g>
                <line
                  className="pointer-events-none stroke-accent"
                  strokeWidth={1.5}
                  x1={handles.turnTop[0]}
                  x2={handles.turnAt[0]}
                  y1={handles.turnTop[1]}
                  y2={handles.turnAt[1]}
                />
                <circle
                  className="cursor-grab fill-surface stroke-accent"
                  cx={handles.turnAt[0]}
                  cy={handles.turnAt[1]}
                  data-hit="handle:rotate"
                  r={7}
                  strokeWidth={2}
                />
              </g>
            ) : null}
            {handles.handles.map(({ h, at }) => (
              <rect
                key={h}
                className={`${CURSOR[h]} fill-surface stroke-accent`}
                data-hit={`handle:${h}`}
                height={10}
                strokeWidth={2}
                width={10}
                x={at[0] - 5}
                y={at[1] - 5}
              />
            ))}
          </g>
        ) : null}
      </svg>
    </div>
  );
}
