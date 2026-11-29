import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { mergeProps, useFocusRing, useHover, useMove } from "react-aria";

import { useI18n, useT } from "@/components/i18n/i18n";

import {
  bothFit,
  clampWidth,
  maxFor,
  PANEL_WIDTH,
  shownPanels,
  type PanelSide,
} from "./panel-model";

/*
 * A work surface's two docked panels (owner rule, 16 Nov 2026, "the work-surface layout", W4 to
 * W7 in `.claude/worktrees/UI-STANDARD-NOTICE.md`): a secondary sidebar at the start side (the
 * list twin of the surface) and an aside at the end side (its settings, details, tabs). They DOCK: each one is a column of the editor row, so opening or
 * closing it resizes the canvas between them; nothing floats over the canvas. Each closes fully
 * with its own toggle (no strip), is resizable, remembered in this browser (a convenience only:
 * the surface renders correctly with storage blocked), and the canvas is never narrower than
 * `CANVAS_MIN`: when both do not fit, opening one closes the other. Opening or closing takes
 * 200 ms (none with reduced motion). In a right-to-left language the panels swap sides because
 * the row is laid out with logical properties; the preview itself never mirrors.
 */

/** The default storage prefix; a surface passes its own so each page kind remembers its panels. */
export const PANEL_STORAGE_KEY = "academorix.workSurface.panel";

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the panel still works for this visit */
  }
}

/**
 * Whether a panel is open and how wide it is, remembered per browser (the fast first paint; a
 * surface that keeps the choice per person on the server seeds and saves it on top of this).
 */
export function usePanel(side: PanelSide, defaultOpen: boolean, storageKey = PANEL_STORAGE_KEY) {
  const KEY = storageKey;
  const [open, setOpenState] = useState<boolean>(() => {
    const v = typeof window === "undefined" ? null : readStored(`${KEY}.${side}.open`);
    return v === null ? defaultOpen : v === "1";
  });
  const [width, setWidthState] = useState<number>(() => {
    const v = typeof window === "undefined" ? null : readStored(`${KEY}.${side}.width`);
    const n = v === null ? NaN : Number(v);
    return Number.isFinite(n) ? clampWidth(side, n) : PANEL_WIDTH[side].def;
  });
  const setOpen = useCallback(
    (v: boolean) => {
      setOpenState(v);
      writeStored(`${KEY}.${side}.open`, v ? "1" : "0");
    },
    [side, KEY],
  );
  const setWidth = useCallback(
    (v: number) => {
      const w = clampWidth(side, v);
      setWidthState(w);
      writeStored(`${KEY}.${side}.width`, String(w));
    },
    [side, KEY],
  );
  return { open, width, setOpen, setWidth };
}

/** The width of an element, followed as it changes. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setW(e ? e.contentRect.width : 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * One docked column. The outer box animates its width; the panel inside keeps its own width so
 * its content never reflows while it opens. Closed, it is `inert` and hidden from assistive tech.
 */
export interface DockedPanelProps {
  side: PanelSide;
  open: boolean;
  width: number;
  /** The widest it may be now (the canvas keeps its minimum). */
  max: number;
  onWidth: (w: number) => void;
  label: string;
  resizeLabel: string;
  /** The separator's spoken value ("320 pixels wide"); defaults to the shared work-surface text. */
  resizeValueText?: (width: number) => string;
  className?: string;
  children: ReactNode;
}

export function DockedPanel({
  side,
  open,
  width,
  max,
  onWidth,
  label,
  resizeLabel,
  resizeValueText,
  className,
  children,
}: DockedPanelProps) {
  const { min } = PANEL_WIDTH[side];
  const drawn = Math.min(width, max);
  return (
    <div
      aria-hidden={!open}
      className={clsx(
        "relative shrink-0 overflow-hidden transition-[width,visibility] duration-200 ease-out motion-reduce:transition-none",
        !open && "invisible",
      )}
      data-open={open}
      data-panel={side}
      inert={!open}
      style={{ width: open ? drawn : 0 }}
    >
      <aside
        aria-label={label}
        className={clsx(
          "absolute inset-y-0 flex min-h-0 flex-col bg-surface",
          side === "start"
            ? "start-0 border-e border-separator"
            : "end-0 border-s border-separator",
          className,
        )}
        style={{ width: drawn }}
      >
        {children}
      </aside>
      {open ? (
        <Resizer
          label={resizeLabel}
          valueText={resizeValueText}
          max={max}
          min={min}
          side={side}
          value={drawn}
          onChange={onWidth}
        />
      ) : null}
    </div>
  );
}

/** The drag handle on a panel's inner edge: pointer, and the arrow keys (React Aria's move). */
function Resizer({
  side,
  value,
  min,
  max,
  label,
  valueText,
  onChange,
}: {
  side: PanelSide;
  value: number;
  min: number;
  max: number;
  label: string;
  valueText?: (width: number) => string;
  onChange: (w: number) => void;
}) {
  const { dir } = useI18n();
  // Dragging toward the canvas widens the panel: that is to the end for the start panel in a
  // left-to-right language, and the other way round for the end panel or a right-to-left one.
  const sign = (side === "start" ? 1 : -1) * (dir === "rtl" ? -1 : 1);
  const start = useRef(value);
  const { moveProps } = useMove({
    onMoveStart() {
      start.current = value;
    },
    onMove(e) {
      const step = e.pointerType === "keyboard" ? 16 : 1;
      start.current = Math.min(max, Math.max(min, start.current + sign * e.deltaX * step));
      onChange(start.current);
    },
  });
  const { hoverProps, isHovered } = useHover({});
  const { focusProps, isFocusVisible } = useFocusRing();
  const t = useT();
  return (
    <div
      {...mergeProps(moveProps, hoverProps, focusProps)}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={value}
      aria-valuetext={
        valueText ? valueText(value) : t("console.workSurface.resize.value", { width: value })
      }
      className={clsx(
        "absolute inset-y-0 z-10 w-1.5 touch-none outline-none",
        side === "start" ? "end-0" : "start-0",
      )}
      data-focus-visible={isFocusVisible}
      data-hovered={isHovered}
      role="separator"
      tabIndex={0}
    >
      <span
        aria-hidden
        className={clsx(
          "absolute inset-y-0 w-0.5 bg-transparent transition-colors duration-(--motion-quick)",
          side === "start" ? "end-0" : "start-0",
          isHovered && "bg-accent/60",
          isFocusVisible && "bg-focus",
        )}
      />
    </div>
  );
}

/** Escape clears the selection (W7): not while a dialog, menu or field has its own Escape. */
export function useEscapeClears(active: boolean, clear: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      // A field, a menu or a popover answers its own Escape first.
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]',
        )
      )
        return;
      // An overlay opened over the editor (a drawer, a dialog) owns Escape while it is up.
      if (document.querySelector('[data-slot="sheet-backdrop"], [role="alertdialog"]')) return;
      clear();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, clear]);
}

/**
 * Both panels of a surface in one hook: their remembered state, the shown/hidden outcome of the
 * 640 px canvas rule, the widest each may be now, and sheet mode below `dockMin` px (W10). The
 * caller renders `rowRef` on the flex row that holds `<DockedPanel side="start">`, the surface and
 * `<DockedPanel side="end">`, and renders the panels' content in `OverlaySheet placement="bottom"`
 * when `docked` is false.
 */
export function useWorkSurfacePanels({
  storageKey = PANEL_STORAGE_KEY,
  docked,
  startDefaultOpen = true,
  endDefaultOpen = false,
}: {
  storageKey?: string;
  /** True from `DOCK_MIN_VIEWPORT` px up: the panels dock. False: they are bottom sheets. */
  docked: boolean;
  startDefaultOpen?: boolean;
  endDefaultOpen?: boolean;
}) {
  const start = usePanel("start", startDefaultOpen, storageKey);
  const end = usePanel("end", endDefaultOpen, storageKey);
  const rowRef = useRef<HTMLDivElement>(null);
  const rowWidth = useElementWidth(rowRef);
  const [last, setLast] = useState<PanelSide>("start");
  const [startSheet, setStartSheet] = useState(false);
  const [endSheet, setEndSheet] = useState(false);
  const shown = shownPanels({
    row: rowWidth,
    startOpen: start.open,
    endOpen: end.open,
    startWidth: start.width,
    endWidth: end.width,
    last,
  });
  const open = useCallback(
    (side: PanelSide) => {
      if (!docked) {
        setStartSheet(side === "start");
        setEndSheet(side === "end");
        return;
      }
      const me = side === "start" ? start : end;
      const other = side === "start" ? end : start;
      me.setOpen(true);
      setLast(side);
      // Both do not fit beside a surface of 640 px: the other one closes.
      if (rowWidth && !bothFit(rowWidth, start.width, end.width)) other.setOpen(false);
    },
    [docked, start, end, rowWidth],
  );
  const close = useCallback(
    (side: PanelSide) => {
      if (!docked) (side === "start" ? setStartSheet : setEndSheet)(false);
      else (side === "start" ? start : end).setOpen(false);
    },
    [docked, start, end],
  );
  const isShown = (side: PanelSide) =>
    docked ? shown[side] : side === "start" ? startSheet : endSheet;
  return {
    rowRef,
    docked,
    start: {
      shown: isShown("start"),
      /** The person's own choice (open or not), which stays when the 640 px rule hides it. */
      chosen: start.open,
      setChosen: start.setOpen,
      width: start.width,
      max: maxFor("start", rowWidth, shown.end ? end.width : 0),
      setWidth: start.setWidth,
      open: () => open("start"),
      close: () => close("start"),
      toggle: () => (isShown("start") ? close("start") : open("start")),
    },
    end: {
      shown: isShown("end"),
      chosen: end.open,
      setChosen: end.setOpen,
      width: end.width,
      max: maxFor("end", rowWidth, shown.start ? start.width : 0),
      setWidth: end.setWidth,
      open: () => open("end"),
      close: () => close("end"),
      toggle: () => (isShown("end") ? close("end") : open("end")),
    },
  };
}
