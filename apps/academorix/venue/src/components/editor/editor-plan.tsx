import {
  addBuilding,
  addGate,
  addPath,
  bounds,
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
  type VenuePin,
} from "@academorix/venue";
import { clsx } from "clsx";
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

import { useI18n, useT } from "@/components/i18n/venue-i18n";

import { marks } from "@/components/plan/venue-plan";
import { plainName, useKindLabel } from "./kind-label";
import type { PlanLayers } from "./layers";
import { snapLevel, splitSpaces, type BuildingLevels } from "./level-view";
import { isOutdoorSpace } from "./snap-hint";
import {
  between,
  cameraFor,
  centredOn,
  everythingBox,
  keepInView,
  plotBox,
  type Camera,
} from "./plan-bounds";
import { ShapeCard } from "./shape-card";
import type { CalibrationPoints, EditorTool, Selection, Underlay } from "./types";
import "../plan/venue-plan.css";

/*
 * The editor's plan: the venue flat and to scale, drawn from the same model and the same markings as the Plan
 * and the 3D scene, with the editing on top (E1, E3, E4). Pointer: choose, drag to move, the eight handles to
 * resize, the turn handle, wheel to zoom, drag on empty ground to pan. Keyboard: arrows nudge 0.5 m (Shift
 * 0.1 m), Delete removes, + and - zoom. Guides from snapping are drawn while dragging. The drawing of a real
 * place never mirrors in Arabic (W11), hence `dir="ltr"`: the physical directions in this file are the plan's
 * own (x right, y down). Every space is a button for the keyboard; the handles are pointer-only and the aside
 * carries the same numbers typed in metres.
 *
 * Every shape is a button (W9): spaces, buildings, gates and paths take the keyboard (Enter or Space chooses),
 * glow and show a hover card with their name and size when the pointer or the keyboard is on them, and carry a
 * solid ring when chosen. They arrive once per load, scaled in and staggered over 600 ms (not at all under
 * reduced motion). Each building shows its own level (`levels`); outdoor spaces are always drawn.
 */

export interface EditorPlanApi {
  zoomBy(factor: number): void;
  /** "Fit the plot": the plot's outline fills the view (a plan has no position to locate, so this is its locate). */
  fit(): void;
  /** "Fit everything": the plot, every shape and the tracing picture. */
  fitAll(): void;
  /** Fly to a plan point, keeping the zoom (no flight under reduced motion). */
  panTo(at: Vec2): void;
  /** The plan point at the centre of what is on screen. */
  centre(): Vec2;
}

export interface EditorPlanProps {
  model: VenueModel;
  /** The level each building shows (a building not listed shows its ground level). */
  levels: BuildingLevels;
  layers: PlanLayers;
  /** The shapes arrive once per page load for this key (the venue's id). */
  arrivalKey: string;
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
  /**
   * Failed or doubtful checks pinned to their spaces (`checkPins`), drawn over the shown spaces: a fail is a filled disc, a
   * warning an open ring, each with a mark. Not clickable here: the checks list beside the plan flies to the space.
   */
  pins?: readonly VenuePin[];
  api: Ref<EditorPlanApi>;
}

export const LIBRARY_DRAG_TYPE = "application/x-academorix-venue-kind";

const MIN_PPM = 0.4;
const MAX_PPM = 240;
const DRAG_PX = 3;
const LIMITS = { min: MIN_PPM, max: MAX_PPM };
const FLIGHT_MS = 240;
const ARRIVE_MS = 600;
const ARRIVE_ONE_MS = 240;
const f2 = (v: number) => Math.round(v * 100) / 100;
const f1 = (v: number) => Math.round(v * 10) / 10;
const clampPpm = (v: number) => Math.min(MAX_PPM, Math.max(MIN_PPM, v));
const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The venues whose shapes have already arrived in this page load: they arrive once, never again on a pan or a remount. */
const ARRIVED = new Set<string>();

/** A shape the pointer or the keyboard is on (the hover card and the glow follow it). */
type Hot = { type: "building" | "gate" | "path"; id: string } | null;

/** Arrival scales a shape about its own middle. */
const ARRIVE_STYLE = { transformBox: "fill-box", transformOrigin: "center" } as const;

/** The look every non-space shape takes while the pointer or the keyboard is on it, or when it is chosen. */
const HALO = "[filter:drop-shadow(0_0_3px_var(--focus))]";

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
  // oxlint-disable-next-line react/refs -- latest-value ref: the pan and zoom handlers read the newest camera, never while rendering
  camRef.current = cam;
  const sizeRef = useRef(size);
  // oxlint-disable-next-line react/refs -- latest-value ref: the pan and zoom handlers read the newest size, never while rendering
  sizeRef.current = size;
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);

  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<VenueModel | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [drawing, setDrawing] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [pathPoints, setPathPoints] = useState<Vec2[]>([]);
  const [pointer, setPointer] = useState<Vec2 | null>(null);
  const [hot, setHot] = useState<Hot>(null);
  const t = useT();
  const { dir: textDir } = useI18n();
  const kindLabel = useKindLabel();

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

  // --- the camera: set at once, or flown over 240 ms (never under reduced motion) ------------------------
  const flight = useRef<number | null>(null);
  const stopFlight = useCallback(() => {
    if (flight.current !== null) cancelAnimationFrame(flight.current);
    flight.current = null;
  }, []);
  useEffect(() => stopFlight, [stopFlight]);
  const flyTo = useCallback(
    (to: Camera) => {
      stopFlight();
      const from = camRef.current;
      if (reducedMotion()) {
        setCam(to);
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / FLIGHT_MS);
        const eased = 1 - Math.pow(1 - k, 3);
        setCam(between(from, to, eased));
        flight.current = k < 1 ? requestAnimationFrame(step) : null;
      };
      flight.current = requestAnimationFrame(step);
    },
    [stopFlight],
  );

  const fit = useCallback(
    (animate = true) => {
      const next = cameraFor(plotBox(p.model), sizeRef.current, LIMITS);
      if (animate) flyTo(next);
      else setCam(next);
    },
    [p.model, flyTo],
  );
  const fitAll = useCallback(() => {
    flyTo(cameraFor(everythingBox(p.model, p.underlay), sizeRef.current, LIMITS));
  }, [p.model, p.underlay, flyTo]);

  useLayoutEffect(() => {
    if (!ready || fitted.current) return;
    fitted.current = true;
    fit(false);
  }, [ready, fit]);

  const zoomAt = useCallback(
    (factor: number, at?: { x: number; y: number }) => {
      stopFlight();
      const c = camRef.current;
      const s = sizeRef.current;
      const next = clampPpm(c.ppm * factor);
      const px = at?.x ?? s.w / 2;
      const py = at?.y ?? s.h / 2;
      // keep the plan point under (px, py) where it is
      const planX = (px - s.w / 2) / c.ppm + c.cx;
      const planY = (py - s.h / 2) / c.ppm + c.cy;
      setCam({ cx: planX - (px - s.w / 2) / next, cy: planY - (py - s.h / 2) / next, ppm: next });
    },
    [stopFlight],
  );

  useImperativeHandle(
    p.api,
    () => ({
      zoomBy: (factor) => zoomAt(factor),
      fit: () => fit(true),
      fitAll,
      panTo: (at) => flyTo(centredOn(camRef.current, at)),
      centre: () => [camRef.current.cx, camRef.current.cy],
    }),
    [zoomAt, fit, fitAll, flyTo],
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
  // outline, paths, gates and buildings do not depend on a level; the spaces do, building by building
  const base = useMemo(() => planDrawing(model, 0), [model]);
  const { shown, faint: otherLevels } = useMemo(
    () => splitSpaces(model, p.levels),
    [model, p.levels],
  );
  const faint = p.layers.otherLevels ? otherLevels : [];

  const sel = p.selection;
  const selSpace = sel?.type === "space" ? model.spaces.find((s) => s.id === sel.id) : undefined;
  const selBuilding =
    sel?.type === "building" ? model.buildings.find((b) => b.id === sel.id) : undefined;

  // W5: when a panel opens or closes the surface resizes; the same point stays under the centre (the camera is
  // centre-based) and a chosen shape is kept in view
  const selCentre: Vec2 | null = selSpace
    ? [selSpace.rect[0] + selSpace.rect[2] / 2, selSpace.rect[1] + selSpace.rect[3] / 2]
    : selBuilding
      ? [
          selBuilding.rect[0] + selBuilding.rect[2] / 2,
          selBuilding.rect[1] + selBuilding.rect[3] / 2,
        ]
      : null;
  const selCentreRef = useRef<Vec2 | null>(null);
  useLayoutEffect(() => {
    selCentreRef.current = selCentre;
  });
  useEffect(() => {
    const at = selCentreRef.current;
    if (!at) return;
    setCam((cur) => keepInView(cur, size, at));
  }, [size]);

  // the shapes arrive once per page load: scaled in, staggered, 600 ms in all; none under reduced motion (W9)
  useEffect(() => {
    if (!ready || ARRIVED.has(p.arrivalKey)) return;
    ARRIVED.add(p.arrivalKey);
    if (reducedMotion()) return;
    const els = svg.current?.querySelectorAll<SVGElement>("[data-arrive]");
    if (!els?.length) return;
    const step = els.length > 1 ? (ARRIVE_MS - ARRIVE_ONE_MS) / (els.length - 1) : 0;
    els.forEach((el, i) => {
      if (typeof el.animate !== "function") return;
      el.animate(
        [
          { opacity: 0, transform: "scale(0.9)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: ARRIVE_ONE_MS,
          delay: i * step,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "backwards",
        },
      );
    });
  }, [ready, p.arrivalKey]);

  // --- the pointer -------------------------------------------------------------------------------
  // `outdoor` is passed when the shape being edited is a space with no building: it snaps on the ground
  const snapOptions = (
    ignore: Iterable<string>,
    e: { altKey: boolean },
    at: Vec2,
    outdoor?: boolean,
  ) => ({
    ignore,
    level: snapLevel(model, p.levels, ignore, at),
    grid: p.snap ? GRID : 0,
    off: !p.snap || e.altKey,
    ...(outdoor === undefined ? {} : { outdoor }),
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
    stopFlight();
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
      const a = snapPoint(model, raw, snapOptions([], e, raw)).point;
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
      const pt = snapPoint(model, raw, snapOptions([], e, raw)).point;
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
      const b = snapPoint(model, raw, snapOptions([], e, raw));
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
          snapOptions(withParts(d.base, d.id), e, raw, isOutdoorSpace(d.base, d.id)),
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
          snapOptions(inside, e, raw),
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
        const pt = snapPoint(
          d.base,
          raw,
          snapOptions(withParts(d.base, d.id), e, raw, isOutdoorSpace(d.base, d.id)),
        );
        setGuides(pt.guides);
        setPreview(
          setSpaceRect(d.base, d.id, resizeRectByHandle(s.rect, s.rotation, d.handle, pt.point)),
        );
      } else {
        const b = d.base.buildings.find((x) => x.id === d.id);
        if (!b) return;
        const inside = d.base.spaces.filter((s) => s.buildingId === d.id).map((s) => s.id);
        const pt = snapPoint(d.base, raw, snapOptions(inside, e, raw));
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
    // oxlint-disable-next-line react/preserve-manual-memoization -- the path depends on the underlay's kind and segments only; the rest of the underlay does not change it
    [u?.kind, u?.segments],
  );
  const nearGate = p.tool === "gate" && pointer ? nearestEdge(model, pointer) : null;

  // --- shapes are buttons (W9) -------------------------------------------------------------------
  const sizeText = (w: number, d: number) =>
    t("console.venueEditor.shape.size", { w: f1(w), d: f1(d) });
  const detailOf = (kind: string, sizeWords: string) =>
    t("console.venueEditor.shape.detail", { kind, size: sizeWords });
  const spaceDetail = (kind: string, rect: Rect) =>
    detailOf(plainName(kindLabel(kind)), sizeText(rect[2], rect[3]));
  const buildingDetail = (rect: Rect) =>
    detailOf(t("console.venueEditor.shape.building"), sizeText(rect[2], rect[3]));
  const gateDetail = (a: Vec2, b: Vec2) =>
    t("console.venueEditor.shape.gateDetail", { w: f1(Math.hypot(b[0] - a[0], b[1] - a[1])) });
  const pathDetail = (width: number) => t("console.venueEditor.shape.pathDetail", { w: f1(width) });
  const pathName = t("console.venueEditor.props.pathTitle");
  /** Enter or Space chooses the shape the keyboard is on; while a tool draws, Enter belongs to the tool. */
  const chooseKey = (choice: NonNullable<Selection>) => (e: KeyboardEvent<SVGGElement>) => {
    if ((e.key !== "Enter" && e.key !== " ") || p.tool !== "select") return;
    e.preventDefault();
    e.stopPropagation();
    p.onSelect(choice);
  };
  const hotProps = (type: "building" | "gate" | "path", id: string) => ({
    onBlur: () => setHot(null),
    onFocus: () => setHot({ type, id }),
    onPointerEnter: () => setHot({ type, id }),
    onPointerLeave: () => setHot(null),
  });
  const shapeClass = clsx("outline-none", p.tool === "select" && "cursor-pointer");

  // the hover card: the space the pointer or keyboard is on (shared with the list and 3D), else another shape
  let card: { at: Vec2; name: string; detail: string } | null = null;
  if (p.tool === "select" && !preview) {
    const space = p.hovered ? shown.find((s) => s.id === p.hovered) : undefined;
    if (space) {
      const [x0, y0, x1] = bounds(corners(space.rect, space.rotation));
      card = {
        at: toScreen([(x0 + x1) / 2, y0]),
        name: p.labelOf(space.id),
        detail: spaceDetail(space.kind, space.rect),
      };
    } else if (hot?.type === "building") {
      const b = base.buildings.find((x) => x.id === hot.id);
      if (b)
        card = {
          at: toScreen([b.rect[0] + b.rect[2] / 2, b.rect[1]]),
          name: b.name,
          detail: buildingDetail(b.rect),
        };
    } else if (hot?.type === "gate") {
      const g = base.gates.find((x) => x.id === hot.id);
      if (g) card = { at: toScreen(g.centre), name: g.name, detail: gateDetail(g.a, g.b) };
    } else if (hot?.type === "path") {
      const path = base.paths.find((x) => x.id === hot.id);
      const mid = path ? path.points[Math.floor((path.points.length - 1) / 2)] : undefined;
      if (path && mid) card = { at: toScreen(mid), name: pathName, detail: pathDetail(path.width) };
    }
  }
  const dimOthers = sel?.type === "space";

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
            points={base.outline.map((q) => q.join(",")).join(" ")}
            style={{ fillOpacity: u?.visible ? 0.55 : 1 }}
          />
          {base.paths.map((path) => {
            const isSel = sel?.type === "path" && sel.id === path.id;
            const isHot = hot?.type === "path" && hot.id === path.id;
            const points = path.points.map((q) => q.join(",")).join(" ");
            return (
              <g
                key={path.id}
                aria-current={isSel ? "true" : undefined}
                aria-label={t("console.venueEditor.shape.aria", {
                  name: pathName,
                  detail: pathDetail(path.width),
                })}
                className={shapeClass}
                data-arrive=""
                data-hit={`path:${path.id}`}
                data-hot={isHot || undefined}
                data-selected={isSel || undefined}
                role="button"
                style={ARRIVE_STYLE}
                tabIndex={0}
                onKeyDown={chooseKey({ type: "path", id: path.id })}
                {...hotProps("path", path.id)}
              >
                {isSel || isHot ? (
                  <polyline
                    className={clsx(
                      "fill-none stroke-mark",
                      isHot && !isSel && `opacity-60 ${HALO}`,
                    )}
                    points={points}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={path.width + 0.8}
                  />
                ) : null}
                <polyline className="venue-plan__path" points={points} strokeWidth={path.width} />
                <polyline
                  className="fill-none stroke-transparent"
                  points={points}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={Math.max(path.width, 12 * px)}
                />
              </g>
            );
          })}
          {base.buildings.map((b) => {
            const isSel = sel?.type === "building" && sel.id === b.id;
            const isHot = hot?.type === "building" && hot.id === b.id;
            return (
              <g
                key={b.id}
                aria-current={isSel ? "true" : undefined}
                aria-label={t("console.venueEditor.shape.aria", {
                  name: b.name,
                  detail: buildingDetail(b.rect),
                })}
                className={shapeClass}
                data-arrive=""
                data-hit={`building:${b.id}`}
                data-hot={isHot || undefined}
                data-selected={isSel || undefined}
                role="button"
                style={ARRIVE_STYLE}
                tabIndex={0}
                onKeyDown={chooseKey({ type: "building", id: b.id })}
                {...hotProps("building", b.id)}
              >
                <rect
                  className={clsx(
                    "venue-plan__building transition-colors motion-reduce:transition-none",
                    (isSel || isHot) && "stroke-mark",
                    isHot && !isSel && HALO,
                  )}
                  height={b.rect[3]}
                  style={
                    isSel
                      ? { strokeOpacity: 1, strokeWidth: 3 }
                      : isHot
                        ? { strokeOpacity: 1, strokeWidth: 2 }
                        : undefined
                  }
                  width={b.rect[2]}
                  x={b.rect[0]}
                  y={b.rect[1]}
                />
              </g>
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

          {shown.map((s) => {
            const isSel = sel?.type === "space" && sel.id === s.id;
            const hov = p.hovered === s.id;
            return (
              <g
                key={s.id}
                aria-current={isSel ? "true" : undefined}
                aria-label={t("console.venueEditor.shape.aria", {
                  name: p.labelOf(s.id),
                  detail: spaceDetail(s.kind, s.rect),
                })}
                className={clsx(
                  "venue-plan__space transition-opacity motion-reduce:transition-none",
                  dimOthers && !isSel && "opacity-75",
                )}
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
                onKeyDown={chooseKey({ type: "space", id: s.id })}
                onPointerEnter={() => p.onHover(s.id)}
                onPointerLeave={() => p.onHover(null)}
              >
                {/* the arrival scales this inner group: the outer one carries the shape's own transform */}
                <g data-arrive="" style={ARRIVE_STYLE}>
                  <rect
                    className="venue-plan__ground"
                    height={s.rect[3]}
                    rx={0.6}
                    style={{ fill: s.part ? "transparent" : s.tint }}
                    width={s.rect[2]}
                  />
                  {marks(s.marks)}
                  <rect
                    className={clsx("venue-plan__ring", (hov || isSel) && "stroke-mark")}
                    height={s.rect[3]}
                    rx={0.6}
                    width={s.rect[2]}
                  />
                </g>
              </g>
            );
          })}

          {base.gates.map((g) => {
            const isSel = sel?.type === "gate" && sel.id === g.id;
            const isHot = hot?.type === "gate" && hot.id === g.id;
            return (
              <g
                key={g.id}
                aria-current={isSel ? "true" : undefined}
                aria-label={t("console.venueEditor.shape.aria", {
                  name: g.name,
                  detail: gateDetail(g.a, g.b),
                })}
                className={shapeClass}
                data-arrive=""
                data-hit={`gate:${g.id}`}
                data-hot={isHot || undefined}
                data-selected={isSel || undefined}
                role="button"
                style={ARRIVE_STYLE}
                tabIndex={0}
                onKeyDown={chooseKey({ type: "gate", id: g.id })}
                {...hotProps("gate", g.id)}
              >
                {isSel || isHot ? (
                  <line
                    className={clsx(
                      "stroke-mark [vector-effect:non-scaling-stroke]",
                      isHot && !isSel && `opacity-60 ${HALO}`,
                    )}
                    strokeLinecap="round"
                    strokeWidth={10}
                    x1={g.a[0]}
                    x2={g.b[0]}
                    y1={g.a[1]}
                    y2={g.b[1]}
                  />
                ) : null}
                <line
                  className="venue-plan__gate"
                  style={isSel ? { strokeWidth: 7 } : undefined}
                  x1={g.a[0]}
                  x2={g.b[0]}
                  y1={g.a[1]}
                  y2={g.b[1]}
                />
                <line
                  className="stroke-transparent [vector-effect:non-scaling-stroke]"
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
              className="pointer-events-none fill-none stroke-mark [vector-effect:non-scaling-stroke]"
              points={corners(selSpace.rect, selSpace.rotation)
                .map((q) => q.join(","))
                .join(" ")}
              strokeWidth={2}
            />
          ) : null}

          {/* what is being drawn */}
          {drawing ? (
            <rect
              className="pointer-events-none fill-accent/15 stroke-mark [vector-effect:non-scaling-stroke]"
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
              className="pointer-events-none fill-none stroke-mark [vector-effect:non-scaling-stroke]"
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
              className="pointer-events-none stroke-mark [vector-effect:non-scaling-stroke]"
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
                  className="stroke-mark [vector-effect:non-scaling-stroke]"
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
          {p.layers.names
            ? shown
                .filter(
                  (s) =>
                    !s.part &&
                    !s.group &&
                    (Math.min(s.rect[2], s.rect[3]) * ppm > 36 ||
                      (sel?.type === "space" && sel.id === s.id)),
                )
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
                })
            : null}
          {p.pins
            ?.filter((pin) =>
              pin.spaceId === null
                ? pin.levelIndex === null
                : shown.some((s) => s.id === pin.spaceId),
            )
            .map((pin) => {
              const c = toScreen([pin.x, pin.y]);
              return (
                <g
                  key={pin.id}
                  className="venue-plan__pin"
                  data-level={pin.level}
                  transform={`translate(${f2(c[0])} ${f2(c[1])})`}
                >
                  <circle r={9} />
                  <text dominantBaseline="central" fontSize={13} textAnchor="middle">
                    !
                  </text>
                </g>
              );
            })}
          {p.layers.names
            ? base.buildings.map((b) => {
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
              })
            : null}
        </g>
        {handles ? (
          <g>
            {handles.turnAt ? (
              <g>
                <line
                  className="pointer-events-none stroke-mark"
                  strokeWidth={1.5}
                  x1={handles.turnTop[0]}
                  x2={handles.turnAt[0]}
                  y1={handles.turnTop[1]}
                  y2={handles.turnAt[1]}
                />
                <circle
                  className="cursor-grab fill-surface stroke-mark"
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
                className={`${CURSOR[h]} fill-surface stroke-mark`}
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
      {card ? (
        <ShapeCard
          detail={card.detail}
          dir={textDir === "rtl" ? "rtl" : "ltr"}
          name={card.name}
          width={size.w}
          x={card.at[0]}
          y={card.at[1]}
        />
      ) : null}
    </div>
  );
}
