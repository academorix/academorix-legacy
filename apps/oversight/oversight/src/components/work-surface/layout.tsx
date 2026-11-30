import { clsx } from "clsx";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import {
  createHoverStore,
  type PanelSide,
  type SurfaceMemory,
} from "@/functions/work-surface.function";

import { HoverProvider } from "./hover";
import { DockedPanel, useSurfacePanels } from "./panels";
import { BottomSheet, type SheetSnap } from "./bottom-sheet";

/*
 * The one layout of a work surface (UI standard W4 to W7, W10, W12): the secondary sidebar on
 * the start side, the surface column in the middle (a 48 px toolbar over the surface, which
 * fills everything left, edge to edge, no card), the aside on the end side. No page header sits
 * above it: the place is said in the top bar. On a phone or a narrow tablet (the surface cannot
 * keep 640 px beside even the narrowest panel) the surface is the whole screen and the list is
 * a bottom sheet. Every work surface of the product is this component; none builds its own.
 */

export interface SurfaceApi {
  mode: "docked" | "sheet";
  memory: SurfaceMemory;
  toggle: (side: PanelSide) => void;
  setOpen: (side: PanelSide, open: boolean) => void;
  sheet: { snap: SheetSnap; setSnap: (snap: SheetSnap) => void };
}

/** The sheet's height while it only shows its head (the count and the handle). */
const PEEK = "5.25rem";
const SHEET_VAR: Record<SheetSnap, string> = { peek: PEEK, half: "50cqh", full: "50cqh" };

export function WorkSurfaceLayout({
  personId,
  kind,
  startId,
  endId,
  startLabel,
  endLabel,
  start,
  end,
  toolbar,
  sheetBody,
  sheetLabel,
  revealEnd,
  children,
}: {
  personId: string;
  /** The kind of page, for what is remembered ("map"). */
  kind: string;
  startId: string;
  endId: string;
  startLabel: string;
  endLabel: string;
  /** The secondary sidebar's content (its head and its scrolling body). */
  start: ReactNode;
  /** The aside's content (its tabs and the tab's body). */
  end: ReactNode;
  /** The toolbar's content; it receives the panels' state for the two toggles. */
  toolbar: (api: SurfaceApi) => ReactNode;
  /** Narrow screens: what the bottom sheet holds (it replaces both panels). */
  sheetBody: (api: SurfaceApi) => ReactNode;
  sheetLabel: string;
  /** A new value opens the aside (a selection was made) or lifts the sheet to half. */
  revealEnd: string | null;
  /** The surface itself (the map). */
  children: ReactNode;
}) {
  const panels = useSurfacePanels(personId, kind);
  const store = useMemo(createHoverStore, []);
  const [snap, setSnap] = useState<SheetSnap>("peek");
  const { mode, memory, setOpen } = panels;

  useEffect(() => {
    if (revealEnd === null) return;
    if (mode === "sheet") setSnap((s) => (s === "peek" ? "half" : s));
    else setOpen("end", true);
    // A new key is a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealEnd]);

  const api: SurfaceApi = {
    mode,
    memory,
    toggle: panels.toggle,
    setOpen: panels.setOpen,
    sheet: { snap, setSnap },
  };
  const docked = mode === "docked";
  const panelProps = (side: PanelSide) => ({
    side,
    open: memory[side].open,
    width: memory[side].width,
    total: panels.total,
    memory,
    animate: panels.animate,
    dragging: panels.dragging,
    onDragging: panels.setDragging,
    onResize: (w: number) => panels.resize(side, w),
  });

  return (
    <HoverProvider store={store}>
      <div ref={panels.ref} className="flex h-full min-h-0 w-full bg-background">
        {docked ? (
          <DockedPanel id={startId} label={startLabel} {...panelProps("start")}>
            {start}
          </DockedPanel>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex h-12 shrink-0 items-center gap-2 overflow-x-auto border-b border-separator bg-surface px-2"
            data-slot="surface-toolbar"
            role="toolbar"
          >
            {toolbar(api)}
          </div>
          <div
            className={clsx(
              "relative min-h-0 flex-1 overflow-hidden",
              !docked && "[container-type:size]",
            )}
            data-slot="surface"
            style={docked ? undefined : ({ "--sheet-h": SHEET_VAR[snap] } as CSSProperties)}
          >
            {children}
            {docked ? null : (
              <BottomSheet label={sheetLabel} peek={PEEK} snap={snap} onSnap={setSnap}>
                {sheetBody(api)}
              </BottomSheet>
            )}
          </div>
        </div>
        {docked ? (
          <DockedPanel id={endId} label={endLabel} {...panelProps("end")}>
            {end}
          </DockedPanel>
        ) : null}
      </div>
    </HoverProvider>
  );
}
