"use client";

/**
 * The one motion script of a page (PAGE-TYPES 8 and 13): mount `<MotionRuntime />` once per page
 * (the root shell). Everything else is CSS in styles/land/motion.css, driven by attributes:
 *
 * - `<html data-motion-ready>` once this runs (never under prefers-reduced-motion): only then do
 *   the hidden start states apply, so without JavaScript every primitive shows its end state.
 * - `data-in` on an element with an entrance token (`wipe land mark roll rise runner stagger fan`)
 *   once it is in view; set once, never removed (an entrance plays once). An element already
 *   scrolled past gets it at once, so nothing stays hidden above the viewport.
 * - `data-live` on the ONE `data-motion~="live"` element that is most in view, only while the tab
 *   is visible (one moving loop at a time; loops stop off screen and in a hidden tab).
 * - `data-t` on each `.ld-hl` under `data-motion~="mark"` (the word, for the marker sweep's copy).
 * - `data-pulse` on a runner line once its dot has drawn the line.
 *
 * One IntersectionObserver, one visibilitychange listener, one MutationObserver (pages swapped by
 * client navigation); no library, no scroll handler, no layout read except the runner's path
 * length when a line starts.
 */
import { useEffect } from "react";

const ENTRANCES = new Set(["wipe", "land", "mark", "roll", "rise", "runner", "stagger", "fan"]);
/** Part of a frame counted as "in view" (the lab's rule): 35 % of it, or 45 % of the window. */
const IN_VIEW = 0.35;

let users = 0;
let stop: (() => void) | null = null;

export function MotionRuntime() {
  useEffect(() => {
    users += 1;
    if (users === 1) stop = start();
    return () => {
      users -= 1;
      if (users === 0 && stop) {
        stop();
        stop = null;
      }
    };
  }, []);
  return null;
}

function tokens(el: Element): string[] {
  return (el.getAttribute("data-motion") ?? "").split(/\s+/).filter(Boolean);
}

/** cubic-bezier(.83, 0, .17, 1), the brand's --ease-sweep, for the runner tween. */
function sweep(x: number): number {
  const [x1, y1, x2, y2] = [0.83, 0, 0.17, 1];
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 22; i++) {
    const v = ((ax * t + bx) * t + cx) * t;
    if (Math.abs(v - x) < 1e-4) break;
    if (v < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return ((ay * t + by) * t + cy) * t;
}

/** Runner line: the dot draws the line (--motion-sweep x 3.4, --ease-sweep), then pulses once. */
function runLine(el: Element) {
  const path = el.querySelector<SVGPathElement>(".ld-runner-line");
  const dot = el.querySelector<SVGGElement>(".ld-runner-dot-g");
  if (!path || !dot) return;
  const len = path.getTotalLength();
  const rest = dot.getAttribute("transform");
  const ms = 1430;
  let t0 = 0;
  const frame = (now: number) => {
    if (!t0) t0 = now;
    const p = Math.min(1, (now - t0) / ms);
    const e = sweep(p);
    path.style.strokeDashoffset = String(1 - e);
    const pt = path.getPointAtLength(len * e);
    dot.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
    if (p < 1) requestAnimationFrame(frame);
    else {
      path.style.strokeDashoffset = "";
      if (rest) dot.setAttribute("transform", rest);
      el.setAttribute("data-pulse", "");
    }
  };
  requestAnimationFrame(frame);
}

function start(): () => void {
  const html = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduce.matches || !("IntersectionObserver" in window)) return () => {};

  const observed = new Set<Element>();
  const ratios = new Map<Element, number>();
  let live: Element | null = null;

  const pickLive = () => {
    let best: Element | null = null;
    let bestRatio = 0;
    if (!document.hidden) {
      for (const [el, r] of ratios) {
        if (el.isConnected && r > bestRatio) {
          best = el;
          bestRatio = r;
        }
      }
    }
    if (best === live) return;
    live?.removeAttribute("data-live");
    best?.setAttribute("data-live", "");
    live = best;
  };

  const io = new IntersectionObserver(
    (entries) => {
      let liveChanged = false;
      for (const entry of entries) {
        const el = entry.target;
        const list = tokens(el);
        const visible =
          entry.isIntersecting &&
          (entry.intersectionRatio >= IN_VIEW ||
            entry.intersectionRect.height >= window.innerHeight * 0.45);
        if (!el.hasAttribute("data-in") && list.some((t) => ENTRANCES.has(t))) {
          const passed = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
          if (visible || passed) {
            el.setAttribute("data-in", "");
            if (list.includes("runner") && visible) runLine(el);
          }
        }
        if (list.includes("live")) {
          ratios.set(el, visible ? entry.intersectionRatio : 0);
          liveChanged = true;
        } else if (el.hasAttribute("data-in")) {
          io.unobserve(el);
          observed.delete(el);
        }
      }
      if (liveChanged) pickLive();
    },
    { threshold: [0, 0.2, IN_VIEW, 0.5, 0.65, 0.8, 1] },
  );

  const scan = () => {
    for (const el of observed) {
      if (!el.isConnected) {
        io.unobserve(el);
        observed.delete(el);
        ratios.delete(el);
      }
    }
    for (const el of document.querySelectorAll("[data-motion]")) {
      if (observed.has(el) || el.hasAttribute("data-in")) continue;
      const list = tokens(el);
      if (list.includes("mark")) {
        const marks = el.classList.contains("ld-hl") ? [el] : el.querySelectorAll(".ld-hl");
        for (const hl of marks) {
          if (!hl.hasAttribute("data-t")) hl.setAttribute("data-t", hl.textContent ?? "");
        }
      }
      observed.add(el);
      io.observe(el);
    }
    pickLive();
  };

  let queued = 0;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      scan();
    });
  });

  const onVisibility = () => pickLive();
  const onReduce = () => {
    if (reduce.matches) teardown();
  };

  function teardown() {
    io.disconnect();
    mo.disconnect();
    if (queued) cancelAnimationFrame(queued);
    document.removeEventListener("visibilitychange", onVisibility);
    reduce.removeEventListener("change", onReduce);
    live?.removeAttribute("data-live");
    html.removeAttribute("data-motion-ready");
  }

  html.setAttribute("data-motion-ready", "");
  scan();
  mo.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", onVisibility);
  reduce.addEventListener("change", onReduce);
  return teardown;
}
