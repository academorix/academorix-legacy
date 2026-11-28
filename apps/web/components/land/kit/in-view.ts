"use client";

/**
 * The one in-view rule for the landing's demos and reveals (ui.md 5g.11 "In view", ACA-2385 part B).
 *
 * - **Start:** when the visible part of the element reaches 25 % of it or 200 px, whichever comes
 *   first (`meetsInView`). Never on mount, never before it is on screen (no positive rootMargin).
 * - **Leave:** when no part of it is on screen. Coming back starts a new round (`round` + 1), so a
 *   looped demo restarts and a counter resets.
 * - **Pause:** while the pointer or keyboard focus is on it (`hold`, on by default), while the tab is
 *   hidden, and while it is off screen. Hover and focus are kept apart: it waits while either one
 *   holds it, and one letting go (the pointer leaving, a blur) never releases the other (WEB-T29).
 *   Resuming after a pause keeps the round. A demo's own play / pause control is marked
 *   `data-demo-free`: pressing or focusing it never holds the demo (a visitor who presses Play wants
 *   it to play), and it lets go of a hold the pointer set.
 * - **Reduced motion:** `reduced` is true on the server and under `prefers-reduced-motion`, and then
 *   `running` is never true: the demo shows its settled frame.
 *
 * One shared IntersectionObserver for every demo on the page; one visibilitychange listener; one
 * media query. A component never makes its own observer or interval (the oxlint guard in the
 * repo's `.oxlintrc.jsonc`, override on `apps/web/components/**`).
 *
 * For the motion check (`scripts/motion-check.mjs`) the hook writes on the element:
 * `data-demo="idle|run|pause"`, and once per page view `data-demo-start` (ms since load when the
 * first round started) with `data-demo-vis` (visible px then), and `data-demo-change` (ms of the
 * first visible change: `useLoop` sets it, or the component calls `markChange()`).
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

/** Part of an element that counts as in view, and the height that counts whatever its size. */
export const IN_VIEW_RATIO = 0.25;
export const IN_VIEW_PX = 200;
/** The first visible change of a looped demo comes this soon after it starts (at most 1.5 s). */
export const FIRST_CHANGE_MS = 1200;

/** A timeline demo is wholly in view when it fits in the window, or fills this much of a shorter window. */
export const WHOLE_VIEW_RATIO = 0.75;

/**
 * The timeline rule, pure (ui.md 5g.11 "Loop", owner 28 Nov): `visible` px of an element `height` px
 * tall in a window `rootHeight` px tall is wholly in view (1 px of rounding allowed), or covers
 * three quarters of the window when the element is taller than that.
 */
export function meetsWholeView(visible: number, height: number, rootHeight: number): boolean {
  if (visible <= 0) return false;
  return visible >= Math.min(height, rootHeight * WHOLE_VIEW_RATIO) - 1;
}

/** The rule, pure: `visible` px of an element `height` px tall. */
export function meetsInView(visible: number, height: number): boolean {
  if (visible <= 0) return false;
  return visible >= Math.min(IN_VIEW_PX, height * IN_VIEW_RATIO);
}

/**
 * Whether a demo may move now, pure: on screen, the tab visible, not held by the pointer or keyboard
 * focus (when it holds, the default), and never under reduced motion.
 */
export function demoRunning(s: {
  inView: boolean;
  hidden: boolean;
  hovered: boolean;
  focused: boolean;
  reduced: boolean;
  hold: boolean;
}): boolean {
  const held = s.hold && (s.hovered || s.focused);
  return s.inView && !s.hidden && !held && !s.reduced;
}

/* ------------------------------------------------------------------ shared observer */

type Listener = (entry: IntersectionObserverEntry) => void;
const listeners = new Map<Element, Listener>();
let shared: IntersectionObserver | null = null;
/** Thresholds fine enough that the 200 px line is met on a tall block too (every 2 %). */
export const IN_VIEW_STEPS: readonly number[] = Array.from({ length: 51 }, (_, i) => i / 50);

function observer(): IntersectionObserver {
  if (!shared) {
    shared = new IntersectionObserver(
      (entries) => {
        for (const e of entries) listeners.get(e.target)?.(e);
      },
      { threshold: [...IN_VIEW_STEPS] },
    );
  }
  return shared;
}

/** Watch an element with the shared observer; returns the unwatch. */
export function watchInView(el: Element, fn: Listener): () => void {
  if (!("IntersectionObserver" in window)) return () => {};
  listeners.set(el, fn);
  observer().observe(el);
  return () => {
    listeners.delete(el);
    shared?.unobserve(el);
  };
}

/* ------------------------------------------------------------------ reduced motion, hidden tab */

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduce(fn: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}
/** True under prefers-reduced-motion, and on the server (the settled frame is the safe first paint). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduce,
    () => window.matchMedia(REDUCE).matches,
    () => true,
  );
}

function subscribeHidden(fn: () => void) {
  document.addEventListener("visibilitychange", fn);
  return () => document.removeEventListener("visibilitychange", fn);
}
/** True while the tab is hidden. */
export function useTabHidden(): boolean {
  return useSyncExternalStore(
    subscribeHidden,
    () => document.hidden,
    () => false,
  );
}

/* ------------------------------------------------------------------ the hook */

export interface DemoInView {
  /** Inside the in-view rule now. */
  inView: boolean;
  /** In view, tab visible, not held, motion allowed: the demo may move. */
  running: boolean;
  /** Under reduced motion (or before hydration): show the settled frame. */
  reduced: boolean;
  /** 0 before the first entry; +1 each time the element comes back into view. */
  round: number;
  /** Has entered at least once in this page view (for one-time reveals). */
  entered: boolean;
  /** With `whole`: wholly in view now (`meetsWholeView`); always true without it. */
  whole: boolean;
  /** Record the first visible change (for the motion check); later calls do nothing. */
  markChange: () => void;
}

export interface DemoInViewOptions {
  /** Pause while the pointer or keyboard focus is on the element (default true). */
  hold?: boolean;
  /**
   * A timeline demo (a story read from its first step): the round starts by the in-view rule, but
   * the demo holds at its first step until the element is wholly in view (`meetsWholeView`), so a
   * visitor never meets it part way through or clipped at the window's edge.
   */
  whole?: boolean;
  /** Called when a round starts (each entry) and when the element leaves the view. */
  onEnter?: (round: number) => void;
  onLeave?: () => void;
}

const sinceLoad = () => Math.round(performance.now());

export function useDemoInView(
  ref: RefObject<Element | null>,
  { hold = true, whole = false, onEnter, onLeave }: DemoInViewOptions = {},
): DemoInView {
  const reduced = useReducedMotion();
  const hidden = useTabHidden();
  const [inView, setInView] = useState(false);
  const [wholeIn, setWholeIn] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [round, setRound] = useState(0);
  const enter = useRef(onEnter);
  const leave = useRef(onLeave);
  useEffect(() => {
    enter.current = onEnter;
    leave.current = onLeave;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let on = false;
    return watchInView(el, (e) => {
      const visible = e.isIntersecting ? e.intersectionRect.height : 0;
      const rootHeight = e.rootBounds?.height ?? window.innerHeight;
      setWholeIn(meetsWholeView(visible, e.boundingClientRect.height, rootHeight));
      if (!on && meetsInView(visible, e.boundingClientRect.height)) {
        on = true;
        if (!el.hasAttribute("data-demo-start")) {
          el.setAttribute("data-demo-start", String(sinceLoad()));
          el.setAttribute("data-demo-vis", String(Math.round(visible)));
        }
        setInView(true);
        setRound((r) => {
          enter.current?.(r + 1);
          return r + 1;
        });
      } else if (on && !e.isIntersecting) {
        on = false;
        setInView(false);
        leave.current?.();
      }
    });
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !hold) return;
    // the demo's own play / pause control never holds it
    const free = (n: unknown) => n instanceof Element && n.closest("[data-demo-free]") !== null;
    const enterPointer = (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHovered(true);
    };
    const leavePointer = () => setHovered(false);
    // pressing the free control lets go of the hold the pointer set
    const onPress = (e: Event) => {
      if (free(e.target)) setHovered(false);
    };
    const focusIn = (e: FocusEvent) => setFocused(!free(e.target));
    const focusOut = (e: FocusEvent) => {
      // focus moving inside the element keeps it held, unless it moves to the free control
      const to = e.relatedTarget;
      if (to instanceof Node && el.contains(to) && !free(to)) return;
      setFocused(false);
    };
    el.addEventListener("pointerenter", enterPointer as EventListener);
    el.addEventListener("pointerleave", leavePointer);
    el.addEventListener("pointerdown", onPress);
    el.addEventListener("focusin", focusIn as EventListener);
    el.addEventListener("focusout", focusOut as EventListener);
    return () => {
      el.removeEventListener("pointerenter", enterPointer as EventListener);
      el.removeEventListener("pointerleave", leavePointer);
      el.removeEventListener("pointerdown", onPress);
      el.removeEventListener("focusin", focusIn as EventListener);
      el.removeEventListener("focusout", focusOut as EventListener);
    };
  }, [ref, hold]);

  const running =
    demoRunning({ inView, hidden, hovered, focused, reduced, hold }) && (!whole || wholeIn);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.setAttribute("data-demo", running ? "run" : inView ? "pause" : "idle");
  }, [ref, running, inView]);

  const markChange = useCallback(() => {
    const el = ref.current;
    if (el && !el.hasAttribute("data-demo-change")) {
      el.setAttribute("data-demo-change", String(sinceLoad()));
    }
  }, [ref]);

  return {
    inView,
    running,
    reduced,
    round,
    entered: round > 0,
    whole: !whole || wholeIn,
    markChange,
  };
}

/* ------------------------------------------------------------------ the loop */

export interface LoopOptions {
  /** One step of the demo: show the next state. `n` counts steps in this round, from 1. */
  onStep: (n: number) => void;
  /** Between steps (ms). */
  every: number;
  /** Before the first step of a round (ms, default FIRST_CHANGE_MS: within 1.5 s of the start). */
  first?: number;
  /** Stop after this many steps in a round (a one-time demo); omit to loop while running. */
  steps?: number;
}

/**
 * Steps a demo while `demo.running`: the first step `first` ms after a round starts, then every
 * `every` ms; a pause (hover, focus, hidden tab) holds the place and resumes with a full `every`; a
 * new round (`demo.round` changes) starts again from step 1.
 */
export function useLoop(
  demo: DemoInView,
  { onStep, every, first = FIRST_CHANGE_MS, steps }: LoopOptions,
) {
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  });
  const count = useRef(0);
  const roundSeen = useRef(0);
  const { running, round, markChange } = demo;

  useEffect(() => {
    if (round !== roundSeen.current) {
      roundSeen.current = round;
      count.current = 0;
    }
    if (!running) return;
    if (steps !== undefined && count.current >= steps) return;
    let t = window.setTimeout(
      function tick() {
        count.current += 1;
        if (count.current === 1) markChange();
        step.current(count.current);
        if (steps !== undefined && count.current >= steps) return;
        t = window.setTimeout(tick, every);
      },
      count.current === 0 ? first : every,
    );
    return () => window.clearTimeout(t);
  }, [running, round, every, first, steps, markChange]);
}
