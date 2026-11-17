import type { VenueLive, VenueLiveStatus, VenueModel } from "@academorix/venue";
import { createVenueView, type VenueView } from "@academorix/venue/scene";
import { useEffect, useLayoutEffect, useRef } from "react";

/*
 * The live 3D pane: the engine (`@academorix/venue/scene`, no React inside) mounted on a div, with what is on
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
  /** The academy's colours for fascias, flags and signs; neutral when absent. */
  brand?: { accent: string; name?: string };
  onSelect(spaceId: string | null): void;
  onHover(spaceId: string | null): void;
  onView(view: VenueView | null): void;
  /** The device offers no 3D (no WebGL): the page shows the Plan with one plain line (G11). */
  onUnavailable(): void;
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

export default function Live3DPane(p: Live3DPaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const view = useRef<VenueView | null>(null);
  const latest = useRef(p);
  useLayoutEffect(() => {
    latest.current = p;
  });

  // mount once
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const v = createVenueView(el, {
      reducedMotion: latest.current.reducedMotion,
      quality: "auto",
      brand: latest.current.brand,
      onSelect: (id) => latest.current.onSelect(id),
      onHover: (id) => latest.current.onHover(id),
      onFrame: (vv) => placeChips(vv),
    });
    view.current = v;
    if (!v) latest.current.onUnavailable();
    else latest.current.onView(v);
    return () => {
      v?.dispose();
      view.current = null;
      latest.current.onView(null);
    };
  }, []);

  // the shape: rebuild the scene, then show what is on again
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setModel(p.model);
    v.setTime(latest.current.hour);
    v.setLevels(latest.current.levels);
    v.setLive(latest.current.live);
    buildChips();
  }, [p.model]);

  // what is on: outlines, floodlights and the chips' words
  useEffect(() => {
    view.current?.setLive(p.live);
    buildChips();
  }, [p.live, p.detailOf]);

  useEffect(() => view.current?.setTime(p.hour), [p.hour]);
  useEffect(() => view.current?.setLevels(p.levels), [p.levels.explode, p.levels.isolate]);
  useEffect(() => {
    const v = view.current;
    if (v && v.selected !== p.selected) v.select(p.selected);
  }, [p.selected]);
  useEffect(() => view.current?.hover(p.hovered), [p.hovered]);

  /** One chip per space, rebuilt when the model or the live state changes; moved every frame by `placeChips`. */
  function buildChips() {
    const box = labels.current;
    const v = view.current;
    if (!box || !v) return;
    box.textContent = "";
    for (const a of v.anchors()) {
      const detail = latest.current.detailOf(a.id);
      const chip = document.createElement("span");
      chip.dataset.space = a.id;
      chip.dataset.busy = String(Boolean(detail));
      chip.className =
        "pointer-events-none absolute top-0 flex max-w-64 items-center gap-1.5 whitespace-nowrap rounded-full border border-separator bg-overlay px-2 py-0.5 type-caption text-foreground shadow-[var(--overlay-shadow)]";
      chip.style.left = "0px"; // rtl-physical: screen coordinates of a real place; the scene never mirrors (W11)
      if (a.status && a.status !== "free") {
        const dot = document.createElement("span");
        dot.className = `size-2 shrink-0 rounded-full ${DOT[a.status]}`;
        chip.appendChild(dot);
      }
      const name = document.createElement("span");
      name.className = "truncate font-medium";
      name.textContent = latest.current.labelOf(a.id);
      chip.appendChild(name);
      if (detail) {
        const more = document.createElement("span");
        more.className = "truncate text-muted";
        more.textContent = detail;
        chip.appendChild(more);
      }
      box.appendChild(chip);
    }
  }

  /** Move the chips to their anchors: the chosen, hovered and busy spaces first, the rest where there is room. */
  function placeChips(v: VenueView) {
    const box = labels.current;
    if (!box) return;
    const placed: [number, number, number, number][] = [];
    const sel = latest.current.selected;
    const hov = latest.current.hovered;
    const rank = (id: string, busy: boolean) => (id === sel || id === hov ? 2 : busy ? 1 : 0);
    const anchors = v.anchors().map((a) => {
      const chip = box.querySelector<HTMLElement>(`[data-space="${CSS.escape(a.id)}"]`);
      return { a, chip, busy: chip?.dataset.busy === "true" };
    });
    anchors.sort((x, y) => rank(y.a.id, y.busy) - rank(x.a.id, x.busy));
    for (const { a, chip } of anchors) {
      if (!chip) continue;
      const w = chip.offsetWidth || 80;
      const h = chip.offsetHeight || 22;
      const r: [number, number, number, number] = [a.x - w / 2, a.y - h, a.x + w / 2, a.y];
      const clash = placed.some(
        (q) => r[0] < q[2] + 4 && q[0] < r[2] + 4 && r[1] < q[3] + 2 && q[1] < r[3] + 2,
      );
      const show = a.visible && (!clash || a.id === sel || a.id === hov);
      chip.style.display = show ? "" : "none";
      if (!show) continue;
      placed.push(r);
      chip.style.transform = `translate3d(${Math.round(r[0])}px, ${Math.round(r[1])}px, 0)`;
      chip.style.borderColor = a.id === sel ? "var(--accent)" : "";
    }
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      <div ref={labels} aria-hidden className="pointer-events-none absolute inset-0" />
    </div>
  );
}
