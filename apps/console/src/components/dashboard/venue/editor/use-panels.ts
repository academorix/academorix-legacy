import { useCallback, useLayoutEffect, useState, type RefObject } from "react";

import { useStored } from "../live/use-stored";
import {
  ASIDE_PANEL,
  fitsBeside,
  KEYS,
  LIST_PANEL,
  needsSheet,
  parseOpen,
  parseWidth,
  reconcileOpen,
  widthLimit,
  type PanelSpec,
} from "./panel-width";

/*
 * The editor's two docked panels as state (W5): open or closed and the width of each, remembered for the
 * signed-in person in this academy (the keys name the editor, so the live Venue page keeps its own), and the
 * rule that the surface keeps 640 px. A panel the person opens when both do not fit closes the other; a
 * window that shrinks later hides the one opened first, and brings it back when there is room again.
 */

export type PanelName = "list" | "aside";

export interface PanelState {
  open: boolean;
  /** The width in use: the person's width, kept inside the limits and the room left for the surface. */
  width: number;
  /** The widest it can be right now (the drag stops here). */
  max: number;
  spec: PanelSpec;
}

/** The editor's own width, kept current (the space beside the rail), starting from a guess before it is measured. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : Math.max(0, window.innerWidth - 64),
  );
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

export function usePanels(container: number) {
  const [listOpenRaw, storeListOpen] = useStored(KEYS.listOpen);
  const [asideOpenRaw, storeAsideOpen] = useStored(KEYS.asideOpen);
  const [listWidthRaw, storeListWidth] = useStored(KEYS.listWidth);
  const [asideWidthRaw, storeAsideWidth] = useStored(KEYS.asideWidth);
  const [winner, setWinner] = useState<PanelName>("aside");

  const listWanted = parseWidth(LIST_PANEL, listWidthRaw);
  const asideWanted = parseWidth(ASIDE_PANEL, asideWidthRaw);
  const open = reconcileOpen({
    container,
    list: { open: parseOpen(listOpenRaw), width: listWanted },
    aside: { open: parseOpen(asideOpenRaw), width: asideWanted },
    winner,
  });

  const listMax = Math.max(
    LIST_PANEL.min,
    widthLimit(LIST_PANEL, container, open.aside ? asideWanted : 0),
  );
  const listWidth = Math.min(listWanted, listMax);
  const asideMax = Math.max(
    ASIDE_PANEL.min,
    widthLimit(ASIDE_PANEL, container, open.list ? listWidth : 0),
  );
  const asideWidth = Math.min(asideWanted, asideMax);

  const setOpen = useCallback(
    (which: PanelName, value: boolean) => {
      const store = which === "list" ? storeListOpen : storeAsideOpen;
      const storeOther = which === "list" ? storeAsideOpen : storeListOpen;
      store(value ? "1" : "0");
      if (!value) return;
      setWinner(which);
      // opening one when both do not fit closes the other (W5)
      const otherOpen = parseOpen(which === "list" ? asideOpenRaw : listOpenRaw);
      if (otherOpen && !fitsBeside(container, listWanted, asideWanted)) storeOther("0");
    },
    [asideOpenRaw, asideWanted, container, listOpenRaw, listWanted, storeAsideOpen, storeListOpen],
  );
  const setWidth = useCallback(
    (which: PanelName, value: number) =>
      (which === "list" ? storeListWidth : storeAsideWidth)(String(Math.round(value))),
    [storeAsideWidth, storeListWidth],
  );

  const list: PanelState = { open: open.list, width: listWidth, max: listMax, spec: LIST_PANEL };
  const aside: PanelState = {
    open: open.aside,
    width: asideWidth,
    max: asideMax,
    spec: ASIDE_PANEL,
  };
  return { sheet: needsSheet(container), list, aside, setOpen, setWidth };
}
