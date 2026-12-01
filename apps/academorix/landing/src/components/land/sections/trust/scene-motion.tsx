"use client";

/**
 * The trust centre's hero scene as a small client island (ACA-2317): the cards are server markup
 * passed as `children`; this draws the lines between them and gives the cards their focus.
 *
 * - Lines: measured from the cards and the hub in physical px (a ResizeObserver, batched to one
 *   frame), so they follow any text length and the page's direction. From the hub's edge to each
 *   card, readers first, then helpers; the hub's ends fan out a little so the lines never stack.
 * - Focus (the hero-map pattern): hover or keyboard focus previews a card, a press pins it
 *   (`aria-pressed`), a second press, Escape, a press outside the scene or 20 s untouched (ui.md
 *   "Frames": a picture a visitor changed goes back; never while the pointer or the focus is on the
 *   scene, `useIdleReset`) clears the pin. The card
 *   in focus gets `data-on` (it lifts and rings), its line lights, and the scene gets `data-active`
 *   (the rest step back). Every word stays visible at rest: focus never reveals trust copy.
 * - Motion (ui.md 5g.11, the in-view rule of `kit/in-view.ts`): `data-in="wait"` once mounted with
 *   motion allowed, `"play"` at the first entry: the hub's ring plays once, the lines draw outward
 *   and their end dots pop (once, never again). `data-run` while the scene is in view, the tab is
 *   visible and no pointer or focus is on it: only then do the comets (and the phone's spine dot)
 *   flow from the hub outward. Reduced motion (and the server) leave both off: the drawn frame.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { useIdleReset } from "#components/land/kit/example-press";
import { useDemoInView } from "#components/land/kit/in-view";
import { SceneLines, SceneSpine, scenePath, type SceneLine } from "./map-drawing";

interface Geometry {
  w: number;
  h: number;
  lines: SceneLine[];
}

const CARD = "button[data-k]";

/** The key of the card an event happened on, or null. */
const keyOf = (t: EventTarget | null) =>
  t instanceof Element ? (t.closest<HTMLElement>(CARD)?.dataset.k ?? null) : null;

/** Each card's line, from the hub's facing edge to the card's facing edge (physical px). */
function measure(grid: HTMLElement): Geometry | null {
  const hub = grid.querySelector<HTMLElement>("[data-hub]");
  if (!hub) return null;
  const g = grid.getBoundingClientRect();
  const hr = hub.getBoundingClientRect();
  const hubMid = hr.left + hr.width / 2;
  const hubY = hr.top + hr.height / 2 - g.top;
  const cards = [...grid.querySelectorAll<HTMLElement>(CARD)];
  const groups = { r: cards.filter((c) => c.dataset.k?.startsWith("r")), h: [] as HTMLElement[] };
  groups.h = cards.filter((c) => c.dataset.k?.startsWith("h"));
  const lines: SceneLine[] = [];
  for (const [kind, list] of [
    ["r", groups.r],
    ["h", groups.h],
  ] as const) {
    // the line ends fan out from the hub's middle: 12 px apart for readers, 16 for helpers
    const step = kind === "r" ? 12 : 16;
    list.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const before = r.left + r.width / 2 < hubMid;
      const x0 = (before ? hr.left : hr.right) - g.left;
      const y0 = hubY + (i - (list.length - 1) / 2) * step;
      const x1 = (before ? r.right : r.left) - g.left;
      const y1 = r.top + r.height / 2 - g.top;
      lines.push({
        k: el.dataset.k ?? `${kind}${i}`,
        d: scenePath(x0, y0, x1, y1),
        x: Math.round(x1 * 10) / 10,
        y: Math.round(y1 * 10) / 10,
        dashed: el.dataset.dashed !== undefined,
      });
    });
  }
  return { w: Math.round(g.width), h: Math.round(g.height), lines };
}

export function TrustSceneFigure({ label, children }: { label: string; children: ReactNode }) {
  const uid = useId().replace(/:/g, "");
  const capId = `${uid}-cap`;
  const fig = useRef<HTMLElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = preview ?? pinned;
  // a pin goes back after 20 s untouched; the pointer or the focus on the scene holds it
  const [held, setHeld] = useState(false);
  const [beat, setBeat] = useState(0);
  const unpin = useCallback(() => setPinned(null), []);
  useIdleReset(pinned !== null, held, beat, unpin);
  const demo = useDemoInView(fig);
  const { entered, markChange } = demo;
  // the draw-in starts at the first entry: the motion check's first visible change
  useEffect(() => {
    if (entered) markChange();
  }, [entered, markChange]);

  // The lines: measured once laid out, again whenever the scene or a card changes size.
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    let raf = 0;
    let last = "";
    const run = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = measure(el);
        const sig = next ? JSON.stringify(next) : "";
        if (sig === last) return;
        last = sig;
        setGeo(next);
      });
    };
    const ro = new ResizeObserver(run);
    ro.observe(el);
    for (const c of el.querySelectorAll(`${CARD}, [data-hub]`)) ro.observe(c);
    run();
    void document.fonts?.ready.then(run);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // The card in focus and the pinned one, on the server-drawn buttons.
  useEffect(() => {
    for (const b of grid.current?.querySelectorAll<HTMLElement>(CARD) ?? []) {
      b.toggleAttribute("data-on", b.dataset.k === active);
      b.setAttribute("aria-pressed", String(b.dataset.k === pinned));
    }
  }, [active, pinned]);

  // A pin clears on Escape and on a press outside the scene.
  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(null);
    };
    const onDown = (e: globalThis.PointerEvent) => {
      if (fig.current && e.target instanceof Node && !fig.current.contains(e.target)) {
        setPinned(null);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [pinned]);

  const onOver = useCallback((e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const k = keyOf(e.target);
    if (k) setPreview(k);
  }, []);
  const onOut = useCallback((e: PointerEvent) => {
    if (e.pointerType !== "mouse" || !keyOf(e.target)) return;
    setPreview(keyOf(e.relatedTarget));
  }, []);
  const onFocus = useCallback((e: FocusEvent) => {
    setHeld(true);
    const k = keyOf(e.target);
    if (k) setPreview(k);
  }, []);
  const onBlur = useCallback((e: FocusEvent) => {
    if (!(e.relatedTarget instanceof Node && fig.current?.contains(e.relatedTarget)))
      setHeld(false);
    if (!keyOf(e.relatedTarget)) setPreview(null);
  }, []);
  const onClick = useCallback((e: MouseEvent) => {
    const k = keyOf(e.target);
    if (!k) return;
    setPinned((p) => (p === k ? null : k));
    setBeat((b) => b + 1);
  }, []);
  const onEnter = useCallback((e: PointerEvent) => {
    if (e.pointerType === "mouse") setHeld(true);
  }, []);
  const onLeave = useCallback(() => {
    if (!fig.current?.contains(document.activeElement)) setHeld(false);
  }, []);

  return (
    <figure
      ref={fig}
      aria-labelledby={capId}
      className="tr-hx-scene"
      data-active={active ?? undefined}
      data-in={demo.reduced ? undefined : entered ? "play" : "wait"}
      data-run={demo.running ? "" : undefined}
      // the scene moves on its own terms: the page's generic card entrance leaves it alone
      data-ld-still=""
      onBlur={onBlur}
      onClick={onClick}
      onFocus={onFocus}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onPointerOut={onOut}
      onPointerOver={onOver}
    >
      <figcaption className="sr-only" id={capId}>
        {label}
      </figcaption>
      <div ref={grid} className="tr-hx-grid">
        {geo ? <SceneLines active={active} h={geo.h} id={uid} lines={geo.lines} w={geo.w} /> : null}
        <SceneSpine />
        {children}
      </div>
    </figure>
  );
}
