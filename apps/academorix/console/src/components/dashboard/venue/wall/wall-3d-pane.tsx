import type { VenueLive, VenueModel } from "@academorix/venue-geometry";
import {
  createVenueView,
  type Quality,
  type VenueView,
  type ViewOptions,
} from "@academorix/venue-geometry/scene";
import { useEffect, useLayoutEffect, useRef } from "react";

import { layoutChips, type ChipForm, type ChipSize } from "../live/chip-layout";
import { useBox } from "./use-box";
import { liveSignature, STATUS_DOT, WALL_CHIP_CLASS, wallFontPx } from "./wall-state";

/*
 * The wall's 3D pane (G9): the engine in wall mode (a slow orbit, no controls, no picking) with a large label
 * over each space. Only reached through `lazy()` (./wall-3d.tsx), so three.js never loads with the console's
 * first page. It runs for a day: the view is created once, a poll that says the same thing changes nothing
 * (`liveSignature`), the labels are rebuilt only when their words change, and the view, its observers and its
 * labels are released on unmount. A label carries a place's name, a status word and counts: never a person.
 */

export interface Wall3DPaneProps {
  model: VenueModel;
  /** The academy's time of day (decimal hours): the sun and the lights follow it. */
  hour: number;
  live: VenueLive | null;
  /** The person's quality choice (G10); "auto" steps down on a slow frame rate. */
  quality: Quality | "auto";
  /** Where and when the venue is: the sun sits over its real spot (G3). */
  place: { date: string; utcOffset: number } | null;
  /** The academy's colours for fascias, flags and signs; neutral when absent. */
  brand?: { accent: string; name?: string };
  /** The device offers no 3D (no WebGL): the wall shows the Plan with one plain line. */
  onUnavailable(): void;
  /** The graphics were reset under the page: the wall shows the Plan with one plain line. */
  onContextLost(): void;
  labelOf(spaceId: string): string;
  /** What follows the name ("On now · 13 of 14 in"); null = the name alone. */
  detailOf(spaceId: string): string | null;
}

/** One label: its elements, measured sizes and what was last written to it (a frame writes only changes). */
interface Chip {
  el: HTMLSpanElement;
  dot: HTMLElement | null;
  detail: HTMLElement | null;
  area: number;
  full: ChipSize;
  short: ChipSize;
  form: ChipForm;
  at: string;
}

export default function Wall3DPane(p: Wall3DPaneProps) {
  const [wrap, size] = useBox<HTMLDivElement>();
  const fontPx = wallFontPx(size.w);
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const view = useRef<VenueView | null>(null);
  const chips = useRef(new Map<string, Chip>());
  const generation = useRef(0);
  /** What the view and the labels were last given, to skip a poll that changed nothing. */
  const last = useRef({ live: "", chips: "" });
  const latest = useRef(p);
  useLayoutEffect(() => {
    latest.current = p;
  });

  // mount once: create the view, put it in wall mode, release everything on the way out
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const options: ViewOptions = {
      reducedMotion: false,
      quality: latest.current.quality,
      brand: latest.current.brand,
      onFrame: (vv) => placeChips(vv),
      onContextLost: () => latest.current.onContextLost(),
    };
    const v = createVenueView(el, options);
    view.current = v;
    if (!v) latest.current.onUnavailable();
    const map = chips.current;
    const box = labels.current;
    return () => {
      generation.current += 1;
      v?.dispose();
      view.current = null;
      map.clear();
      if (box) box.textContent = "";
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the 3D view is made once per mount; it reads the latest props through `latest`
  }, []);

  // the shape: rebuild the scene, put the sun over the real place, show what is on, turn wall mode on
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setModel(p.model);
    const place = latest.current.place;
    if (place) v.setPlace({ pin: p.model.plot.pin, ...place });
    v.setTime(latest.current.hour);
    v.setLevels({ explode: false, isolate: null });
    v.setLive(latest.current.live);
    last.current.live = liveSignature(latest.current.live);
    v.setWall(false);
    v.setWall(true); // a new shape flies to the wall's pose again
    buildChips(true);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new model is the trigger for a rebuild; the chip builder reads the latest props
  }, [p.model]);

  // the place and the date shown: the sun follows
  useEffect(() => {
    const v = view.current;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the sun moves only when the date or offset changes, not on every new place object
    if (v && p.place) v.setPlace({ pin: p.model.plot.pin, ...p.place });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the sun moves only when the date or offset changes, not on every new place object
  }, [p.place?.date, p.place?.utcOffset, p.model]);

  // what is on: only a poll that changed something touches the view or the labels
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const sig = liveSignature(p.live);
    if (sig !== last.current.live) {
      last.current.live = sig;
      v.setLive(p.live);
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `detailOf` and `labelOf` are triggers: new words rebuild the chips; the builder reads the latest props
    buildChips(false);
  }, [p.live, p.detailOf, p.labelOf]);

  useEffect(() => view.current?.setTime(p.hour), [p.hour]);
  useEffect(() => view.current?.setQuality(p.quality), [p.quality]);
  // a new screen size changes the label font: measure the labels again
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `fontPx` is the trigger: a new label font size measures the labels again
    measureChips();
  }, [fontPx]);

  /** The label's form: full (dot, name, word and counts), short (the name alone) or hidden. */
  function applyForm(c: Chip, form: ChipForm) {
    if (c.form === form) return;
    c.form = form;
    c.el.style.display = form === "hidden" ? "none" : "";
    const short = form === "short";
    if (c.dot) c.dot.style.display = short ? "none" : "";
    if (c.detail) c.detail.style.display = short ? "none" : "";
  }

  /**
   * One label per space, rebuilt only when a name, a status or a word changed, and measured here once:
   * `placeChips` then only moves them (no layout read in a frame).
   */
  function buildChips(force: boolean) {
    const box = labels.current;
    const v = view.current;
    if (!box || !v) return;
    const anchors = v.anchors().map((a) => ({
      id: a.id,
      status: a.status,
      name: latest.current.labelOf(a.id),
      detail: latest.current.detailOf(a.id),
    }));
    const sig = anchors
      .map((a) => `${a.id}\u0001${a.status}\u0001${a.name}\u0001${a.detail}`)
      .join("\u0002");
    if (!force && sig === last.current.chips) return;
    last.current.chips = sig;
    const mine = (generation.current += 1);
    box.textContent = "";
    chips.current.clear();
    const areas = new Map(
      latest.current.model.spaces.map((s) => [s.id, Math.max(0, s.rect[2] * s.rect[3])]),
    );
    for (const a of anchors) {
      const el = document.createElement("span");
      el.dataset.space = a.id;
      el.className = WALL_CHIP_CLASS;
      el.style.left = "0px"; // rtl-physical: screen coordinates of a real place; the scene never mirrors (W11)
      el.style.display = "none";
      let dot: HTMLElement | null = null;
      if (a.status && a.status !== "free") {
        dot = document.createElement("span");
        dot.className = `size-[0.6em] shrink-0 rounded-full ${STATUS_DOT[a.status]}`;
        el.appendChild(dot);
      }
      const name = document.createElement("span");
      name.className = "truncate font-semibold";
      name.textContent = a.name;
      el.appendChild(name);
      let more: HTMLElement | null = null;
      if (a.detail) {
        more = document.createElement("span");
        more.className = "truncate text-muted";
        more.textContent = a.detail;
        el.appendChild(more);
      }
      box.appendChild(el);
      chips.current.set(a.id, {
        el,
        dot,
        detail: more,
        area: areas.get(a.id) ?? 0,
        full: { w: 120, h: 32 },
        short: { w: 120, h: 32 },
        form: "hidden",
        at: "",
      });
    }
    measureChips();
    // a late font changes the widths: measure again once the fonts are in
    void document.fonts?.ready.then(() => {
      if (generation.current === mine) measureChips();
    });
  }

  /** Read every label's size in both forms: three passes, so the browser lays out three times, not per label. */
  function measureChips() {
    const list = [...chips.current.values()];
    for (const c of list) {
      c.el.style.visibility = "hidden";
      c.el.style.display = "";
    }
    for (const c of list) c.full = { w: c.el.offsetWidth || 120, h: c.el.offsetHeight || 32 };
    for (const c of list) {
      if (c.dot) c.dot.style.display = "none";
      if (c.detail) c.detail.style.display = "none";
    }
    for (const c of list) c.short = { w: c.el.offsetWidth || 120, h: c.el.offsetHeight || 32 };
    for (const c of list) {
      if (c.dot) c.dot.style.display = "";
      if (c.detail) c.detail.style.display = "";
      c.el.style.visibility = "";
      c.el.style.display = "none";
      c.form = "hidden";
      c.at = "";
    }
  }

  /** Move the labels to their anchors with the same ranking and overlap rule as the live page. */
  function placeChips(v: VenueView) {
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
        selected: false,
        hovered: false,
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
    }
  }

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      <div
        ref={labels}
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ fontSize: fontPx }}
      />
    </div>
  );
}
