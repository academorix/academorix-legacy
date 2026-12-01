import type { VenueLive, VenueLiveStatus, VenueModel } from "@academorix/venue-geometry";
import {
  createVenueView,
  type Quality,
  type VenueView,
  type ViewOptions,
} from "@academorix/venue-geometry/scene";
import { useEffect, useLayoutEffect, useRef } from "react";

import { liveSignature } from "../wall/wall-state";
import { layoutChips, type ChipForm, type ChipSize } from "./chip-layout";

/*
 * The live 3D pane: the engine (`@academorix/venue-geometry/scene`, no React inside) mounted on a div, with what is on
 * (`setLive`: an outline per status, floodlights that follow the lit spaces) and a chip over each busy space.
 * Only reached through `lazy()` (./live-3d.tsx), so three.js never loads with the console's first page (ADR
 * 0058, G12). A chip carries a place's name, a status word, the name of what is on and counts: never a person.
 */

export interface Live3DPaneProps {
  model: VenueModel;
  /** The time of day the sun and the dusk rule use (decimal hours). */
  hour: number;
  live: VenueLive | null;
  selected: string | null;
  hovered: string | null;
  levels: { explode: boolean; isolate: number | null };
  reducedMotion: boolean;
  /** The person's quality choice (G10); "auto" starts high and steps down on a slow frame rate. */
  quality: Quality | "auto";
  /** Where and when the venue is: the sun is placed over its real spot (G3). Null until known. */
  place: { date: string; utcOffset: number } | null;
  /** The academy's colours for fascias, flags and signs; neutral when absent. */
  brand?: { accent: string; name?: string };
  onSelect(spaceId: string | null): void;
  onHover(spaceId: string | null): void;
  onView(view: VenueView | null): void;
  /** The device offers no 3D (no WebGL): the page shows the Plan with one plain line (G11). */
  onUnavailable(): void;
  /** The graphics were reset under the page (the engine's `onContextLost`): the page shows the Plan with one plain line. */
  onContextLost(): void;
  labelOf(spaceId: string): string;
  /** What follows the name on a busy space's chip ("On now · Training · 13 of 14 in"); null = no chip. */
  detailOf(spaceId: string): string | null;
}

/** The dot beside a chip's name: a token colour per status (the words carry the meaning too). */
const DOT: Record<VenueLiveStatus, string> = {
  live: "bg-accent",
  next: "bg-warning",
  hired: "bg-foreground",
  clash: "bg-danger",
  closed: "bg-muted",
  free: "bg-transparent",
};

/** One chip: its elements, measured sizes and what was last written to it (so a frame writes only changes). */
interface Chip {
  el: HTMLSpanElement;
  dot: HTMLElement | null;
  detail: HTMLElement | null;
  area: number;
  full: ChipSize;
  short: ChipSize;
  form: ChipForm;
  at: string;
  selected: boolean;
}

/** The engine's options with the context-lost callback (added to the engine beside this page). */
type PaneOptions = ViewOptions & { onContextLost?: () => void };

export default function Live3DPane(p: Live3DPaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const view = useRef<VenueView | null>(null);
  /** The chips by space id: built when the model or the live state changes, measured once, moved every frame. */
  const chips = useRef(new Map<string, Chip>());
  const generation = useRef(0);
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
      quality: latest.current.quality,
      brand: latest.current.brand,
      onSelect: (id) => latest.current.onSelect(id),
      onHover: (id) => latest.current.onHover(id),
      onFrame: (vv) => placeChips(vv),
      onContextLost: () => latest.current.onContextLost(),
    };
    const v = createVenueView(el, options);
    view.current = v;
    if (!v) latest.current.onUnavailable();
    else latest.current.onView(v);
    const map = chips.current;
    return () => {
      generation.current += 1;
      v?.dispose();
      view.current = null;
      map.clear();
      latest.current.onView(null);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the 3D view is made once per mount; it reads the latest props through `latest`
  }, []);

  // the shape: rebuild the scene, put the sun over the real place, then show what is on again
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setModel(p.model);
    const place = latest.current.place;
    if (place) v.setPlace({ pin: p.model.plot.pin, ...place });
    v.setTime(latest.current.hour);
    v.setLevels(latest.current.levels);
    v.setLive(latest.current.live);
    buildChips();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new model is the trigger for a rebuild; the chip builder reads the latest props
  }, [p.model]);

  // the place and the date shown (the data's own instant): the sun follows
  useEffect(() => {
    const v = view.current;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the sun moves only when the date or offset changes, not on every new place object
    if (v && p.place) v.setPlace({ pin: p.model.plot.pin, ...p.place });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the sun moves only when the date or offset changes, not on every new place object
  }, [p.place?.date, p.place?.utcOffset, p.model]);

  // what is on: outlines, floodlights and the chips' words. The page polls every few seconds and most answers say the
  // same thing: the signature (statuses, lines, counts, lit spaces; not the moment) skips the rebuild and the
  // three forced layouts a rebuild costs when nothing changed.
  const liveSig = liveSignature(p.live);
  useEffect(() => {
    view.current?.setLive(p.live);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the live signature and `detailOf` are the triggers; the chip builder reads the latest props
    buildChips();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the live signature stands for `p.live`: an unchanged poll skips the rebuild
  }, [liveSig, p.detailOf]);

  useEffect(() => view.current?.setTime(p.hour), [p.hour]);
  useEffect(() => view.current?.setQuality(p.quality), [p.quality]);
  // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- levels apply only when explode or isolate changes, not on every new levels object
  useEffect(() => view.current?.setLevels(p.levels), [p.levels.explode, p.levels.isolate]);
  useEffect(() => {
    const v = view.current;
    if (v && v.selected !== p.selected) v.select(p.selected);
  }, [p.selected]);
  useEffect(() => view.current?.hover(p.hovered), [p.hovered]);

  /** The chip's form: full (dot, name, what is on), short (the name alone) or hidden. */
  function applyForm(c: Chip, form: ChipForm) {
    if (c.form === form) return;
    c.form = form;
    c.el.style.display = form === "hidden" ? "none" : "";
    const short = form === "short";
    if (c.dot) c.dot.style.display = short ? "none" : "";
    if (c.detail) c.detail.style.display = short ? "none" : "";
  }

  /**
   * One chip per space, rebuilt when the model or the live state changes and measured here, once: the full
   * chip, then the name alone. `placeChips` then only moves them (no layout read in a frame).
   */
  function buildChips() {
    const box = labels.current;
    const v = view.current;
    if (!box || !v) return;
    const mine = (generation.current += 1);
    box.textContent = "";
    chips.current.clear();
    const areas = new Map(
      latest.current.model.spaces.map((s) => [s.id, Math.max(0, s.rect[2] * s.rect[3])]),
    );
    for (const a of v.anchors()) {
      const detail = latest.current.detailOf(a.id);
      const el = document.createElement("span");
      el.dataset.space = a.id;
      el.dataset.busy = String(Boolean(detail));
      el.className =
        "pointer-events-none absolute top-0 flex max-w-64 items-center gap-1.5 whitespace-nowrap rounded-control border border-separator bg-overlay px-2 py-0.5 type-caption text-foreground shadow-[var(--overlay-shadow)]";
      el.style.left = "0px"; // rtl-physical: screen coordinates of a real place; the scene never mirrors (W11)
      el.style.display = "none";
      let dot: HTMLElement | null = null;
      if (a.status && a.status !== "free") {
        dot = document.createElement("span");
        dot.className = `size-2 shrink-0 rounded-full ${DOT[a.status]}`;
        el.appendChild(dot);
      }
      const name = document.createElement("span");
      name.className = "truncate font-medium";
      name.textContent = latest.current.labelOf(a.id);
      el.appendChild(name);
      let more: HTMLElement | null = null;
      if (detail) {
        more = document.createElement("span");
        more.className = "truncate text-muted";
        more.textContent = detail;
        el.appendChild(more);
      }
      box.appendChild(el);
      chips.current.set(a.id, {
        el,
        dot,
        detail: more,
        area: areas.get(a.id) ?? 0,
        full: { w: 80, h: 22 },
        short: { w: 80, h: 22 },
        form: "hidden",
        at: "",
        selected: false,
      });
    }
    measureChips();
    // a late font changes the widths: measure again once the fonts are in
    void document.fonts?.ready.then(() => {
      if (generation.current === mine) measureChips();
    });
  }

  /** Read every chip's size in both forms: three passes, so the browser lays out three times, not per chip. */
  function measureChips() {
    const list = [...chips.current.values()];
    for (const c of list) {
      c.el.style.visibility = "hidden";
      c.el.style.display = "";
    }
    for (const c of list) {
      c.full = { w: c.el.offsetWidth || 80, h: c.el.offsetHeight || 22 };
    }
    for (const c of list) {
      if (c.dot) c.dot.style.display = "none";
      if (c.detail) c.detail.style.display = "none";
    }
    for (const c of list) {
      c.short = { w: c.el.offsetWidth || 80, h: c.el.offsetHeight || 22 };
    }
    for (const c of list) {
      if (c.dot) c.dot.style.display = "";
      if (c.detail) c.detail.style.display = "";
      c.el.style.visibility = "";
      c.el.style.display = "none";
      c.form = "hidden";
      c.at = "";
    }
  }

  /**
   * Move the chips to their anchors. The ranking and the overlap rule are `layoutChips`: the chosen, hovered,
   * busy and larger spaces keep their chip, the others shrink to the name and only the lowest priorities
   * disappear when there is no room. Nothing here reads layout; only changes are written.
   */
  function placeChips(v: VenueView) {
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
        full: c.full,
        short: c.short,
      });
    }
    for (const place of layoutChips(candidates)) {
      const c = chips.current.get(place.id);
      if (!c) continue;
      applyForm(c, place.form);
      if (place.form === "hidden") continue;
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
