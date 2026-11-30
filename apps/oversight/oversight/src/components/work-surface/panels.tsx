import { LayoutSideContentLeft, LayoutSideContentRight } from "@gravity-ui/icons";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { useI18n } from "@/components/i18n/i18n";
import {
  PANELS,
  clampWidth,
  fitMemory,
  layoutMode,
  parseMemory,
  resizePanel,
  serialiseMemory,
  setPanelOpen,
  surfaceKey,
  widestFor,
  type PanelSide,
  type SurfaceMemory,
} from "@/functions/work-surface.function";

/*
 * The two docked panels of a work surface (UI standard W5): the secondary sidebar on the start
 * side and the aside on the end side. They push the surface, never float over it; each is full
 * height, surface-coloured, with a 1 px border on its inner edge, no shadow and its own scroll;
 * each closes fully with its toggle (no strip), opens and closes in 200 ms (the `--motion-snap`
 * token, 0 under reduced motion) while the surface resizes with it, and is remembered per
 * person and kind of page. The surface keeps at least 640 px: when both do not fit, opening one
 * closes the other (`lib/work-surface.ts`).
 *
 * Hand-built, not HeroUI Pro `Resizable`: that part lays panels out in percentages of one group
 * and collapses them by dragging; the rule needs pixel limits (280 to 420, 320 to 480), a 640 px
 * floor for the surface that decides which panel gives way, a width that animates on open and
 * close and is remembered per person. The handle is a WAI-ARIA window splitter (a focusable
 * `separator` with arrow keys), as Resizable's own handle is.
 */

interface PanelsApi {
  /** Put on the element the panels and the surface share: its width is the room. */
  ref: (el: HTMLElement | null) => void;
  total: number | null;
  mode: "docked" | "sheet";
  memory: SurfaceMemory;
  /** The widths change by a drag: no animation meanwhile. */
  dragging: boolean;
  /** False until the first layout, so the panels do not slide in on arrival. */
  animate: boolean;
  toggle: (side: PanelSide) => void;
  setOpen: (side: PanelSide, open: boolean) => void;
  resize: (side: PanelSide, width: number) => void;
  setDragging: (on: boolean) => void;
}

/** What is open and how wide, remembered per person and kind of page (ids and numbers only). */
export function useSurfacePanels(personId: string, kind: string): PanelsApi {
  const key = surfaceKey(personId, kind);
  const [wish, setWish] = useState<SurfaceMemory>(() => {
    try {
      return parseMemory(window.localStorage.getItem(key));
    } catch {
      return parseMemory(null);
    }
  });
  const [total, setTotal] = useState<number | null>(null);
  const [keep, setKeep] = useState<PanelSide>("start");
  const [dragging, setDragging] = useState(false);
  const [animate, setAnimate] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);

  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    const measure = () => setTotal(Math.round(el.getBoundingClientRect().width));
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(el);
  }, []);

  const measured = total !== null;
  useEffect(() => {
    if (!measured) return;
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [measured]);

  const memory = useMemo(
    () => (total === null ? wish : fitMemory(total, wish, keep)),
    [total, wish, keep],
  );

  const commit = useCallback(
    (next: SurfaceMemory) => {
      setWish(next);
      try {
        window.localStorage.setItem(key, serialiseMemory(next));
      } catch {
        /* storage blocked: the layout still works for this visit */
      }
    },
    [key],
  );

  const setOpen = useCallback(
    (side: PanelSide, open: boolean) => {
      if (total === null) return;
      if (open) setKeep(side);
      commit(setPanelOpen(total, memory, side, open));
    },
    [total, memory, commit],
  );
  const toggle = useCallback(
    (side: PanelSide) => setOpen(side, !memory[side].open),
    [memory, setOpen],
  );
  const resize = useCallback(
    (side: PanelSide, width: number) => {
      if (total === null) return;
      commit(resizePanel(total, memory, side, width));
    },
    [total, memory, commit],
  );

  return {
    ref,
    total,
    mode: total === null ? "docked" : layoutMode(total),
    memory,
    dragging,
    animate,
    toggle,
    setOpen,
    resize,
    setDragging,
  };
}

/** The toggle of a panel: an icon button, never the primary action (W4). */
export function PanelToggle({
  side,
  open,
  label,
  controls,
  onPress,
}: {
  side: PanelSide;
  open: boolean;
  /** The accessible name and tooltip, said for the state it will move to ("Hide the list"). */
  label: string;
  controls?: string;
  onPress: () => void;
}) {
  const Icon = side === "start" ? LayoutSideContentLeft : LayoutSideContentRight;
  return (
    <IconButton
      aria-controls={controls}
      aria-expanded={open}
      label={label}
      variant={open ? "secondary" : "ghost"}
      onPress={onPress}
    >
      {/* The panels swap sides in a right-to-left language, so the icon does too. */}
      <Icon aria-hidden className="size-4 rtl:-scale-x-100" />
    </IconButton>
  );
}

/** The splitter on a panel's inner edge: pointer drag and arrow keys. */
function Splitter({
  side,
  width,
  max,
  label,
  onResize,
  onDragging,
}: {
  side: PanelSide;
  width: number;
  max: number;
  label: string;
  onResize: (width: number) => void;
  onDragging: (on: boolean) => void;
}) {
  const { dir } = useI18n();
  // Dragging towards the surface widens a panel: start side right in LTR, left in RTL.
  const sign = (side === "start" ? 1 : -1) * (dir === "rtl" ? -1 : 1);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const spec = PANELS[side];
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width };
    onDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onResize(drag.current.width + (e.clientX - drag.current.x) * sign);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    onDragging(false);
  };
  return (
    <div
      className={clsx(
        "docked-panel__splitter absolute inset-y-0 z-10 w-2 touch-none",
        // On the inner edge: the end of a start panel, the start of an end panel.
        side === "start" ? "end-0" : "start-0",
      )}
      onLostPointerCapture={up}
      onPointerCancel={up}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
    >
      {/* The keyboard and screen readers resize with a native range input: arrows, Home, End, Page keys. */}
      <input
        aria-label={label}
        className="docked-panel__range pointer-events-none absolute inset-0 m-0 h-full w-full opacity-0"
        dir={sign > 0 ? "ltr" : "rtl"}
        max={max}
        min={spec.min}
        step={16}
        type="range"
        value={width}
        onChange={(e) => onResize(Number(e.target.value))}
      />
    </div>
  );
}

/**
 * One docked panel: the box animates its width, the content keeps the open width so it never
 * reflows while the box opens or closes, and a closed panel is inert and takes no room.
 */
export function DockedPanel({
  side,
  id,
  label,
  open,
  width,
  total,
  memory,
  animate,
  dragging,
  onResize,
  onDragging,
  children,
}: {
  side: PanelSide;
  id: string;
  /** The panel's accessible name. */
  label: string;
  open: boolean;
  width: number;
  total: number | null;
  memory: SurfaceMemory;
  animate: boolean;
  dragging: boolean;
  onResize: (width: number) => void;
  onDragging: (on: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const max =
    total === null ? PANELS[side].max : Math.max(PANELS[side].min, widestFor(side, total, memory));
  return (
    <aside
      aria-label={label}
      className={clsx(
        "docked-panel relative h-full shrink-0 overflow-hidden bg-surface",
        animate && !dragging && "docked-panel--animated",
      )}
      data-side={side}
      data-state={open ? "open" : "closed"}
      id={id}
      inert={!open}
      style={{ width: open ? clampWidth(side, width) : 0 }}
    >
      <div
        className={clsx(
          // The 1 px border on the inner edge; own scroll below the head the content brings.
          "flex h-full flex-col",
          side === "start" ? "border-e border-separator" : "border-s border-separator",
        )}
        style={{ width: clampWidth(side, width) }}
      >
        {children}
      </div>
      {open ? (
        <Splitter
          label={t("oversight.surface.resize", { name: label })}
          max={max}
          side={side}
          width={clampWidth(side, width)}
          onDragging={onDragging}
          onResize={onResize}
        />
      ) : null}
    </aside>
  );
}
