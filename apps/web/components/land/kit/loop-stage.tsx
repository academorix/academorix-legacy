"use client";

/**
 * A looped product demo whose motion is the page's own CSS (keyframes that start from the kit
 * runtime's `data-in`, as the add-on heroes do): the demo's stage element, drawn by this client
 * part so the one in-view rule can drive it (ui.md 5g.11 "In view", ACA-2385, ACA-2384).
 *
 * The CSS stays the source of every move; this only drives its finite animations (Web Animations
 * API, transform and opacity as the CSS wrote them) by the rule of `useDemoInView` and `useLoop`:
 *
 * - **Start:** a new round (the stage comes into view) plays the demo from its start at once, unless
 *   it is already playing (its first entrance, which the runtime started). Before its first entrance
 *   the stage starts it itself, on the kit's rule (`arm`: the host's `data-in`). A stage painted
 *   settled in the first window therefore plays as soon as the page is live: its first change comes
 *   with the CSS's own first delay (each demo's is under 1.5 s).
 * - **Loop:** while it is on screen it plays again every `every` ms (the demo's length plus a rest
 *   on its settled frame); a demo still playing is never cut.
 * - **Pause:** hover, keyboard focus and a hidden tab hold it where it is; it carries on after.
 * - **Leave:** off screen it goes back to its start, so it returns playing, never with a jump.
 * - **Reduced motion:** nothing is touched (the runtime never arms the CSS, the settled frame shows).
 *
 * Endless loops in the same stage (a breathing glow, a ring on `data-live`) are left alone.
 *
 *   <LoopStage aria-label={…} className="ao-sms-phone" every={6500} role="img">…</LoopStage>
 */
import {
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";

import { useDemoInView, useLoop } from "./in-view";

type StageTag = "div" | "figure" | "span" | "ol" | "ul";

/** The runtime's entrance tokens (`motion-client.tsx`): a host carrying one starts on `data-in`. */
const ENTRANCES = new Set(["wipe", "land", "mark", "roll", "rise", "runner", "stagger", "fan"]);

const tokens = (el: Element) => (el.getAttribute("data-motion") ?? "").split(/\s+/);

/**
 * A one-time reveal inside the stage, never replayed: a heading's marker sweep (`.ld-hl`), what the
 * enter runtime brings in (`data-ld-enter`), and anything under its own entrance host in the stage.
 */
function isReveal(root: Element, stage: Element, target: Element): boolean {
  for (let n: Element | null = target; n; n = n.parentElement) {
    // the stage (or its scope) brought in by the enter runtime: its own entrance is a reveal, the
    // demo inside it is not
    if (n === stage || n === root) return n === target && n.matches("[data-ld-enter]");
    if (n.matches(".ld-hl, [data-ld-enter]")) return true;
    if (n.hasAttribute("data-motion") && tokens(n).some((t) => ENTRANCES.has(t))) return true;
  }
  return false;
}

/**
 * The finite CSS animations of the demo: of the stage, or of its `scope` ancestor when the demo is
 * wider than the stage (endless loops and one-time reveals are not the demo).
 */
function finite(el: Element, scope?: string): Animation[] {
  const root = (scope && el.closest(scope)) || el;
  if (typeof root.getAnimations !== "function") return [];
  return root.getAnimations({ subtree: true }).filter((a) => {
    if (typeof CSSAnimation !== "undefined" && !(a instanceof CSSAnimation)) return false;
    const effect = a.effect as KeyframeEffect | null;
    if (!effect || effect.getTiming().iterations === Infinity) return false;
    return !(effect.target && isReveal(root, el, effect.target));
  });
}

/**
 * Start the demo's CSS on the kit's rule: the nearest entrance host above the stage (the section
 * whose `[data-in]` the CSS keys on) gets `data-in` when the stage comes into view, if the runtime
 * has armed the page and has not set it yet (its own rule waits for 35 % of the host). Set once,
 * never removed, as the runtime does.
 */
function arm(el: Element) {
  if (!document.documentElement.hasAttribute("data-motion-ready")) return;
  let host = el.closest("[data-motion]");
  while (host) {
    if (tokens(host).some((t) => ENTRANCES.has(t))) {
      if (!host.hasAttribute("data-in")) host.setAttribute("data-in", "");
      return;
    }
    host = host.parentElement?.closest("[data-motion]") ?? null;
  }
}

/**
 * The demo's animations, the ones seen before included: a finished animation whose fill is not
 * `forwards` (`backwards`, `none`) drops out of `getAnimations()`, yet it is still the CSS's
 * animation and replays from its start. One the CSS has since removed (`idle`) is let go.
 */
function collect(el: Element, seen: Set<Animation>, scope?: string): Animation[] {
  for (const a of finite(el, scope)) seen.add(a);
  for (const a of seen) if (a.playState === "idle") seen.delete(a);
  return [...seen];
}

/** Play every one again from its start (its delay included). */
function replay(list: Animation[]) {
  for (const a of list) {
    try {
      a.currentTime = 0;
      a.play();
    } catch {
      /* an animation that cannot be replayed keeps its frame */
    }
  }
}

export function LoopStage({
  as = "div",
  every,
  scope,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "style"> & {
  /** The element drawn (default `div`). */
  as?: StageTag;
  /** From one start of the demo to the next (ms): its length plus a rest on the settled frame. */
  every: number;
  /**
   * A selector of an ancestor holding the whole demo, when it is wider than the stage (a hero whose
   * pitch is its backdrop and whose panel is the stage): its animations are the demo's.
   */
  scope?: string;
  children?: ReactNode;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLElement>(null);
  const demo = useDemoInView(ref);
  const { inView, running, reduced, round, markChange } = demo;
  const begun = useRef(0);
  const seen = useRef(new Set<Animation>());

  // A new round plays from the start; a pause holds the place; leaving goes back to the start.
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    const list = collect(el, seen.current, scope);
    if (!inView) {
      // before its first entrance the runtime owns it (a first-window hero is already playing)
      if (round === 0) return;
      for (const a of list) {
        a.pause();
        a.currentTime = 0;
      }
      return;
    }
    if (!running) {
      for (const a of list) if (a.playState === "running") a.pause();
      return;
    }
    if (round !== begun.current && !list.length) {
      // the runtime has not started the demo's CSS yet: start it now (it plays from its start)
      arm(el);
      const started = collect(el, seen.current, scope);
      if (started.length) {
        begun.current = round;
        markChange();
      }
      return;
    }
    const playing = list.some((a) => a.playState === "running");
    if (round !== begun.current && !playing) {
      begun.current = round;
      replay(list);
    } else {
      // a round that came in while the demo plays carries on with it; a pause resumes
      begun.current = round;
      for (const a of list) if (a.playState === "paused") a.play();
    }
    if (list.length) markChange();
  }, [inView, running, reduced, round, markChange, scope]);

  useLoop(demo, {
    every,
    first: every,
    onStep: () => {
      const el = ref.current;
      if (!el) return;
      const list = collect(el, seen.current, scope);
      if (list.some((a) => a.playState === "running")) return;
      replay(list);
    },
  });

  // one tag name for the types: every StageTag takes the same HTML attributes
  const Tag = as as "div";
  return (
    <Tag {...rest} ref={ref as RefObject<HTMLDivElement>}>
      {children}
    </Tag>
  );
}
