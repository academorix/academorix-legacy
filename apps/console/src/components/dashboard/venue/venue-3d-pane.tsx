import type { VenueModel } from "@academorix/venue";
import { createVenueView, type SceneCounts, type VenueView } from "@academorix/venue/scene";
import { useEffect, useLayoutEffect, useRef } from "react";

/*
 * The 3D pane: a thin wrapper that mounts the engine (`@academorix/venue/scene`, no React inside) on a div.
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
  onSelect(spaceId: string | null): void;
  onHover(spaceId: string | null): void;
  /** The view once built (null when it unmounts), with the build's numbers. */
  onView(view: VenueView | null, build: { buildMs: number; counts: SceneCounts } | null): void;
  /** The device offers no 3D (no WebGL): the page shows the Plan with one plain line (G11). */
  onUnavailable(): void;
  labelOf(spaceId: string): string;
}

export default function Venue3DPane(p: Venue3DPaneProps) {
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
      onSelect: (id) => latest.current.onSelect(id),
      onHover: (id) => latest.current.onHover(id),
      onFrame: (vv) => placeLabels(vv),
    });
    view.current = v;
    if (!v) latest.current.onUnavailable();
    return () => {
      v?.dispose();
      view.current = null;
      latest.current.onView(null, null);
    };
  }, []);

  // the model: rebuild the scene
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const build = v.setModel(p.model);
    v.setTime(latest.current.hour);
    v.setLevels(latest.current.levels);
    renderLabels();
    latest.current.onView(v, build);
  }, [p.model]);

  useEffect(() => view.current?.setTime(p.hour), [p.hour]);
  useEffect(() => view.current?.setLevels(p.levels), [p.levels.explode, p.levels.isolate]);
  useEffect(() => {
    const v = view.current;
    if (v && v.selected !== p.selected) v.select(p.selected);
  }, [p.selected]);
  useEffect(() => view.current?.hover(p.hovered), [p.hovered]);

  function renderLabels() {
    const box = labels.current;
    const v = view.current;
    if (!box || !v) return;
    box.textContent = "";
    for (const a of v.anchors()) {
      const chip = document.createElement("span");
      chip.dataset.space = a.id;
      chip.className =
        "pointer-events-none absolute top-0 whitespace-nowrap rounded-full border border-separator bg-overlay px-2 py-0.5 type-caption text-foreground shadow-[var(--overlay-shadow)]";
      chip.style.left = "0px"; // rtl-physical: screen coordinates of a real place; the scene never mirrors (W11)
      chip.textContent = latest.current.labelOf(a.id);
      box.appendChild(chip);
    }
  }

  /** Move the name chips to their anchors; drop the ones that would overlap a chip already placed. */
  function placeLabels(v: VenueView) {
    const box = labels.current;
    if (!box) return;
    const placed: [number, number, number, number][] = [];
    const sel = latest.current.selected;
    const hov = latest.current.hovered;
    const anchors = v
      .anchors()
      .sort((a, b) => Number(b.id === sel || b.id === hov) - Number(a.id === sel || a.id === hov));
    for (const a of anchors) {
      const chip = box.querySelector<HTMLElement>(`[data-space="${CSS.escape(a.id)}"]`);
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
      chip.dataset.selected = String(a.id === sel);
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
