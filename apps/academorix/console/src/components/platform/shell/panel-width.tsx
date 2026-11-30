import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { useT } from "@/components/i18n/i18n";

import {
  clampPanelWidth,
  draggedPanelWidth,
  maxPanelWidth,
  PANEL_DEFAULT_WIDTH,
  PANEL_MIN_WIDTH,
  panelWidthKey,
  parsePanelWidth,
  steppedPanelWidth,
} from "./panel-width-model";

/*
 * The panel slot's width on desktop (ACA-2434, rules in panel-width-model.ts): read for the
 * signed-in person from this browser's storage, clamped to the window as it resizes, previewed
 * while the edge is dragged and remembered on release or a key press.
 */

function subscribe(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}
const viewportNow = () => window.innerWidth;
const viewportServer = () => 1440;

function read(key: string): number | null {
  try {
    return parsePanelWidth(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key: string, width: number | null) {
  try {
    if (width === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(width));
  } catch {
    // Private mode or storage full: the width holds until reload.
  }
}

export interface PanelWidth {
  /** The width to draw now (the dragged one while dragging). */
  width: number;
  /** While the edge is dragged (the width follows without its transition). */
  isDragging: boolean;
  preview(width: number): void;
  commit(width: number): void;
  reset(): void;
}

export function usePanelWidth(userId: string | null): PanelWidth {
  const key = panelWidthKey(userId);
  const viewport = useSyncExternalStore(subscribe, viewportNow, viewportServer);
  const [stored, setStored] = useState<number | null>(() => read(key));
  const [live, setLive] = useState<number | null>(null);
  // Another person signs in on this device: their own width.
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setStored(read(key));
  }
  const width = clampPanelWidth(live ?? stored ?? PANEL_DEFAULT_WIDTH, viewport);
  const preview = useCallback((w: number) => setLive(w), []);
  const commit = useCallback(
    (w: number) => {
      const next = w === PANEL_DEFAULT_WIDTH ? null : w;
      setLive(null);
      setStored(next);
      write(key, next);
    },
    [key],
  );
  const reset = useCallback(() => commit(PANEL_DEFAULT_WIDTH), [commit]);
  return { width, isDragging: live !== null, preview, commit, reset };
}

/**
 * The panel's inner edge: a vertical separator with its value. Drag it, move it with the arrow
 * keys (wider is towards the page, so the arrows mirror in Arabic), Home or a double-click goes
 * back to the default width. Mouse, pen and touch alike; never on a phone (the panel is a sheet).
 */
export function PanelResizeEdge({ panel }: { panel: PanelWidth }) {
  const t = useT();
  const drag = useRef<{ x: number; start: number; dir: "ltr" | "rtl" } | null>(null);
  const { width, preview, commit, reset } = panel;
  const dirOf = (el: HTMLElement): "ltr" | "rtl" =>
    getComputedStyle(el).direction === "rtl" ? "rtl" : "ltr";

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: width, dir: dirOf(e.currentTarget) };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) preview(draggedPanelWidth(d.start, d.x, e.clientX, d.dir, window.innerWidth));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    commit(draggedPanelWidth(d.start, d.x, e.clientX, d.dir, window.innerWidth));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // The panel is at the inline end: the arrow that points at the page makes it wider.
    const rtl = dirOf(e.currentTarget) === "rtl";
    const wider = rtl ? "ArrowRight" : "ArrowLeft";
    const narrower = rtl ? "ArrowLeft" : "ArrowRight";
    if (e.key === wider) commit(steppedPanelWidth(width, 1, window.innerWidth));
    else if (e.key === narrower) commit(steppedPanelWidth(width, -1, window.innerWidth));
    else if (e.key === "Home") reset();
    else if (e.key === "End") commit(maxPanelWidth(window.innerWidth));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      aria-label={t("console.shell.panelResize")}
      aria-orientation="vertical"
      aria-valuemax={maxPanelWidth(typeof window === "undefined" ? 1440 : window.innerWidth)}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuenow={width}
      aria-valuetext={t("console.shell.panelWidth", { width })}
      className="group absolute inset-y-0 start-0 z-10 flex w-2.5 max-[1024px]:hidden cursor-col-resize touch-none items-center justify-center outline-none"
      data-slot="panel-resize-edge"
      role="separator"
      tabIndex={0}
      title={t("console.shell.panelResizeHint")}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      onPointerCancel={end}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
    >
      <span className="h-10 w-1 rounded-control bg-separator transition-colors group-hover:bg-accent group-focus-visible:bg-accent group-focus-visible:ring-2 group-focus-visible:ring-focus group-active:bg-accent" />
    </div>
  );
}
