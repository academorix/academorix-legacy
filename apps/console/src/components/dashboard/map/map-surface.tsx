import { LayoutSideContentLeft, LayoutSideContentRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { useWorkSurface, type WorkSurfaceOptions } from "@/components/platform/shell/work-surface";
import { useT } from "@/lib/i18n";

import { useMediaQuery } from "../crud/use-media-query";

/*
 * The shared work-surface frame for a map (UI standard, work surface W4 to W7, W10, W12): one
 * 48 px toolbar row at the top of the surface column, two docked panels that push the surface
 * (the list twin at the start, Details at the end), and the surface filling everything left,
 * edge to edge. Nothing floats over the surface but its own controls. Panels are icon-button
 * toggles (never the lime primary), close fully, and are remembered per person on this device
 * per page kind. The surface is never narrower than 640 px: opening one panel closes the
 * other when both do not fit. On a phone the surface is the screen, the list is a sheet below
 * it and Details replace the list in the same sheet.
 *
 * The rail folding to icons (W1), the empty page header (W2) and the views in the top bar (W3)
 * belong to the app shell: this frame declares itself a work surface with `useWorkSurface`.
 */

const LIST_W = 320;
const ASIDE_W = 360;
/** 320 + 360 + the 640 floor, plus the folded rail. */
const BOTH_FIT = "(min-width: 1400px)";

const storageKey = (kind: string, panel: string) => `academorix.console.map.${kind}.${panel}`;
const read = (kind: string, panel: string, fallback: boolean) => {
  try {
    const v = window.localStorage.getItem(storageKey(kind, panel));
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};

export interface MapSurfaceProps {
  /** The page kind the panel choice is remembered under ("schedule", "facilities"). */
  kind: string;
  /** The surface (a `LazyVenueMap`). */
  children: ReactNode;
  /** The list twin: in view, by branch. Already holds its own head (title, count) and scroll. */
  list?: ReactNode;
  listLabel: string;
  /** Details of the selection, else what belongs to the surface (layers, legend). */
  aside?: ReactNode;
  asideLabel: string;
  /** True when something is chosen: the aside opens on its Details. */
  hasSelection?: boolean;
  /** Toolbar content between the toggles: search or picker, scope, Filter menu, mode switch. */
  toolbar?: ReactNode;
  /** At most one primary action, at the toolbar's end. */
  action?: ReactNode;
  /** The page's views for the top bar (W3); with them the page header is hidden (W2). */
  views?: WorkSurfaceOptions;
}

export function MapSurface({
  kind,
  children,
  list,
  listLabel,
  aside,
  asideLabel,
  hasSelection = false,
  toolbar,
  action,
  views,
}: MapSurfaceProps) {
  const t = useT();
  useWorkSurface(views);
  const reduce = useReducedMotion();
  const wide = useMediaQuery("(min-width: 900px)");
  const both = useMediaQuery(BOTH_FIT);
  const [listOpen, setListOpen] = useState(() => read(kind, "list", true));
  const [asideOpen, setAsideOpen] = useState(() => read(kind, "aside", false));
  const remember = useCallback(
    (panel: "list" | "aside", open: boolean) => {
      try {
        window.localStorage.setItem(storageKey(kind, panel), open ? "1" : "0");
      } catch {
        /* private mode: the choice lasts until reload */
      }
    },
    [kind],
  );
  const setList = useCallback(
    (open: boolean) => {
      setListOpen(open);
      remember("list", open);
      if (open && !both) {
        setAsideOpen(false);
        remember("aside", false);
      }
    },
    [both, remember],
  );
  const setAside = useCallback(
    (open: boolean) => {
      setAsideOpen(open);
      remember("aside", open);
      if (open && !both) {
        setListOpen(false);
        remember("list", false);
      }
    },
    [both, remember],
  );
  // Selecting opens the aside on Details.
  useEffect(() => {
    if (hasSelection && aside && !asideOpen) setAside(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new selection opens it
  }, [hasSelection]);

  const showList = Boolean(list) && listOpen && (wide || !(asideOpen && hasSelection));
  const showAside = Boolean(aside) && asideOpen;
  const slide = { duration: reduce ? 0 : 0.2, ease: [0.32, 0.72, 0, 1] as const };

  const toggle = (
    side: "list" | "aside",
    open: boolean,
    label: string,
    onChange: (o: boolean) => void,
  ) => (
    <Button
      isIconOnly
      aria-expanded={open}
      aria-label={label}
      size="sm"
      variant={open ? "secondary" : "ghost"}
      onPress={() => onChange(!open)}
    >
      {side === "list" ? (
        <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      ) : (
        <LayoutSideContentRight aria-hidden className="size-4 rtl:-scale-x-100" />
      )}
    </Button>
  );

  const listPanel = (
    <motion.section
      key="list"
      animate={{ width: wide ? LIST_W : "100%", opacity: 1 }}
      aria-label={listLabel}
      className={clsx(
        "flex min-h-0 shrink-0 flex-col overflow-hidden bg-surface",
        wide ? "border-e border-separator" : "h-[45%] border-t border-separator",
      )}
      data-slot="map-list"
      exit={wide ? { width: 0, opacity: 0 } : { opacity: 0 }}
      initial={reduce ? false : wide ? { width: 0, opacity: 0 } : { opacity: 0 }}
      transition={slide}
    >
      <div className="flex min-h-0 flex-1 flex-col" style={wide ? { width: LIST_W } : undefined}>
        {list}
      </div>
    </motion.section>
  );

  const asidePanel = (
    <motion.aside
      key="aside"
      animate={{ width: wide ? ASIDE_W : "100%", opacity: 1 }}
      aria-label={asideLabel}
      className={clsx(
        "flex min-h-0 shrink-0 flex-col overflow-hidden bg-surface",
        wide ? "border-s border-separator" : "h-[55%] border-t border-separator",
      )}
      data-slot="map-aside"
      exit={wide ? { width: 0, opacity: 0 } : { opacity: 0 }}
      initial={reduce ? false : wide ? { width: 0, opacity: 0 } : { opacity: 0 }}
      transition={slide}
    >
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        style={wide ? { width: ASIDE_W } : undefined}
      >
        {aside}
      </div>
    </motion.aside>
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col" data-slot="map-surface">
      <div
        className="flex h-12 shrink-0 items-center gap-2 border-b border-separator bg-surface px-2"
        data-slot="map-toolbar"
        role="toolbar"
        aria-label={t("console.map.surface.toolbar")}
      >
        {list ? toggle("list", listOpen, listLabel, setList) : null}
        <div className="flex min-w-0 flex-1 items-center gap-2">{toolbar}</div>
        {action}
        {aside ? toggle("aside", asideOpen, asideLabel, setAside) : null}
      </div>
      <div className={clsx("flex min-h-0 flex-1", wide ? "flex-row" : "flex-col")}>
        {wide ? (
          <>
            <AnimatePresence initial={false}>{showList ? listPanel : null}</AnimatePresence>
            <div className="relative min-h-0 min-w-0 flex-1" data-slot="map-canvas">
              {children}
            </div>
            <AnimatePresence initial={false}>{showAside ? asidePanel : null}</AnimatePresence>
          </>
        ) : (
          <>
            <div className="relative min-h-0 min-w-0 flex-1" data-slot="map-canvas">
              {children}
            </div>
            <AnimatePresence initial={false} mode="wait">
              {showAside && hasSelection ? asidePanel : showList ? listPanel : null}
            </AnimatePresence>
          </>
        )}
      </div>
    </div>
  );
}
