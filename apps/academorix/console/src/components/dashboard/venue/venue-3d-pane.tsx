import type { VenueModel } from "@academorix/venue-geometry";
import {
  createVenueView,
  type Quality,
  type SceneCounts,
  type VenueView,
  type ViewOptions,
} from "@academorix/venue-geometry/scene";
import { useEffect, useLayoutEffect, useRef } from "react";

import { layoutChips, type ChipSize } from "./live/chip-layout";

/*
 * The 3D pane: a thin wrapper that mounts the engine (`@academorix/venue-geometry/scene`, no React inside) on a div.
 * This file is only reached through `lazy()` (./venue-3d.tsx), so three.js arrives with the 3D view and never
 * in the console's first load (ADR 0058, G12). Labels float over the canvas as plain elements moved once per
 * frame; they carry a place's name only, never a person.
 */

export interface Venue3DPaneProps {
  model: VenueModel;
  hour: number;
  selected: string | null;
  hovered: string | null;
  levels: { explode: boolean; isolate: number | null };
  reducedMotion: boolean;
  /** The person's quality choice (G10); "auto" when absent. */
  quality?: Quality | "auto";
  /** Where and when the venue is, so the sun sits over its real spot (G3). */
  place?: { date: string; utcOffset: number } | null;
  onSelect(spaceId: string | null): void;
  onHover(spaceId: string | null): void;
  /** The view once built (null when it unmounts), with the build's numbers. */
  onView(view: VenueView | null, build: { buildMs: number; counts: SceneCounts } | null): void;
  /** The device offers no 3D (no WebGL): the page shows the Plan with one plain line (G11). */
  onUnavailable(): void;
  /** The graphics were reset under the page: the page shows the Plan with one plain line. */
  onContextLost?(): void;
  labelOf(spaceId: string): string;
}

/** A name chip: its element, size and what was last written (a frame writes only changes). */
interface Chip {
  el: HTMLSpanElement;
  size: ChipSize;
  area: number;
  shown: boolean;
  at: string;
  selected: boolean;
}

/** The engine's options with the context-lost callback (added to the engine beside this page). */
type PaneOptions = ViewOptions & { onContextLost?: () => void };

export default function Venue3DPane(p: Venue3DPaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const view = useRef<VenueView | null>(null);
  const chips = useRef(new Map<string, Chip>());
  const latest = useRef(p);
  useLayoutEffect(() => {
    latest.current = p;
  });

  // mount once
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const options: PaneOptions = {
      reducedMotion: latest.current.reducedMotion,
      quality: latest.current.quality ?? "auto",
      onSelect: (id) => latest.current.onSelect(id),
      onHover: (id) => latest.current.onHover(id),
      onFrame: (vv) => placeLabels(vv),
      onContextLost: () => (latest.current.onContextLost ?? latest.current.onUnavailable)(),
    };
    const v = createVenueView(el, options);
    view.current = v;
    if (!v) latest.current.onUnavailable();
    const map = chips.current;
    return () => {
      v?.dispose();
      view.current = null;
      map.clear();
      latest.current.onView(null, null);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the 3D view is made once per mount; it reads the latest props through `latest`
  }, []);

  // the model: rebuild the scene
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const build = v.setModel(p.model);
    const place = latest.current.place;
    if (place) v.setPlace({ pin: p.model.plot.pin, ...place });
    v.setTime(latest.current.hour);
    v.setLevels(latest.current.levels);
    renderLabels();
    latest.current.onView(v, build);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new model is the trigger for a rebuild; the label renderer reads the latest props
  }, [p.model]);

  useEffect(() => {
    const v = view.current;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the sun moves only when the date or offset changes, not on every new place object
    if (v && p.place) v.setPlace({ pin: p.model.plot.pin, ...p.place });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the sun moves only when the date or offset changes, not on every new place object
  }, [p.place?.date, p.place?.utcOffset, p.model]);
  useEffect(() => view.current?.setTime(p.hour), [p.hour]);
  useEffect(() => view.current?.setQuality(p.quality ?? "auto"), [p.quality]);
  // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- levels apply only when explode or isolate changes, not on every new levels object
  useEffect(() => view.current?.setLevels(p.levels), [p.levels.explode, p.levels.isolate]);
  useEffect(() => {
    const v = view.current;
    if (v && v.selected !== p.selected) v.select(p.selected);
  }, [p.selected]);
  useEffect(() => view.current?.hover(p.hovered), [p.hovered]);

  /** One name chip per space, measured once here; `placeLabels` only moves them. */
  function renderLabels() {
    const box = labels.current;
    const v = view.current;
    if (!box || !v) return;
    box.textContent = "";
    chips.current.clear();
    const areas = new Map(
      latest.current.model.spaces.map((s) => [s.id, Math.max(0, s.rect[2] * s.rect[3])]),
    );
    const made: Chip[] = [];
    for (const a of v.anchors()) {
      const el = document.createElement("span");
      el.dataset.space = a.id;
      el.className =
        "pointer-events-none absolute top-0 whitespace-nowrap rounded-control border border-separator bg-overlay px-2 py-0.5 type-caption text-foreground shadow-[var(--overlay-shadow)]";
      el.style.left = "0px"; // rtl-physical: screen coordinates of a real place; the scene never mirrors (W11)
      el.style.visibility = "hidden";
      el.textContent = latest.current.labelOf(a.id);
      box.appendChild(el);
      const chip: Chip = {
        el,
        size: { w: 80, h: 22 },
        area: areas.get(a.id) ?? 0,
        shown: true,
        at: "",
        selected: false,
      };
      chips.current.set(a.id, chip);
      made.push(chip);
    }
    for (const c of made) c.size = { w: c.el.offsetWidth || 80, h: c.el.offsetHeight || 22 };
    for (const c of made) {
      c.el.style.visibility = "";
      c.el.style.display = "none";
      c.shown = false;
    }
  }

  /**
   * Move the name chips to their anchors. The chosen and hovered places keep theirs, then the larger ones; a
   * chip that would overlap is left out only when there is really no room (the list shows every space).
   * Nothing here reads layout.
   */
  function placeLabels(v: VenueView) {
    const sel = latest.current.selected;
    const hov = latest.current.hovered;
    const candidates = [];
    for (const a of v.anchors()) {
      const c = chips.current.get(a.id);
      if (!c) continue;
      candidates.push({
        id: a.id,
        x: a.x,
        y: a.y,
        visible: a.visible,
        status: a.status,
        area: c.area,
        selected: a.id === sel,
        hovered: a.id === hov,
        full: c.size,
        short: c.size,
      });
    }
    for (const place of layoutChips(candidates)) {
      const c = chips.current.get(place.id);
      if (!c) continue;
      const show = place.form !== "hidden";
      if (c.shown !== show) {
        c.shown = show;
        c.el.style.display = show ? "" : "none";
      }
      if (!show) continue;
      const at = `translate3d(${Math.round(place.x)}px, ${Math.round(place.y)}px, 0)`;
      if (c.at !== at) {
        c.at = at;
        c.el.style.transform = at;
      }
      const isSel = place.id === sel;
      if (c.selected !== isSel) {
        c.selected = isSel;
        c.el.dataset.selected = String(isSel);
        c.el.style.borderColor = isSel ? "var(--accent)" : "";
      }
    }
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" data-testid="venue-canvas" />
      <div ref={labels} aria-hidden className="pointer-events-none absolute inset-0" />
    </div>
  );
}
