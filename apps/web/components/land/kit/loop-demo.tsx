"use client";

/**
 * LoopDemo: a looped product demo in frames, on the one in-view rule (ui.md 5g.11 "In view" and
 * "Loop", ACA-2384 point 3, ACA-2385). The demo draws frame `frame` of `frames`; the kit decides
 * which one is showing:
 *
 * - **Start:** when the demo meets the in-view rule (25 % of it or 200 px; never on mount). Its first
 *   change comes `first` ms after (default 1.2 s: within the 1.5 s the rule allows).
 * - **Loop:** one frame on every `every` ms while it is on screen, wrapping to the first frame.
 * - **Pause:** hover, keyboard focus, a hidden tab and off screen hold the frame where it is.
 * - **Return:** coming back into view starts the round again from the first frame.
 * - **Reduced motion:** the `settled` frame, never moving (default the first).
 *
 * The frame is also written as `data-frame` on the stage (for CSS-only demos), next to the hook's
 * `data-demo` state for the motion check. Frame 0 is what the server draws: the settled first paint.
 *
 *   <LoopDemo aria-label={copy.label} every={4000} frames={academies.length} role="img">
 *     {(frame) => <SiteMock academy={academies[frame]} />}
 *   </LoopDemo>
 */
import {
  createElement,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { FIRST_CHANGE_MS, useDemoInView, useLoop, type DemoInView } from "./in-view";
import { loopFrame } from "./motion-kit-core";

type StageTag = "div" | "figure" | "section" | "span" | "ol" | "ul";

export function LoopDemo({
  as = "div",
  frames,
  every,
  first = FIRST_CHANGE_MS,
  settled = 0,
  hold = true,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "children" | "style"> & {
  /** The element drawn (default `div`). */
  as?: StageTag;
  /** How many frames the demo has (2 or more to move). */
  frames: number;
  /** From one frame to the next (ms). */
  every: number;
  /** Before the first change of a round (ms, at most 1500). */
  first?: number;
  /** The frame shown under reduced motion. */
  settled?: number;
  /** Pause while the pointer or focus is on it (default true). */
  hold?: boolean;
  /** Draw a frame; `demo` carries the in-view state (running, round, reduced). */
  children: (frame: number, demo: DemoInView) => ReactNode;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLElement>(null);
  const demo = useDemoInView(ref, { hold });
  const [step, setStep] = useState(0);
  // a new round (back in view) starts from the first frame
  const [round, setRound] = useState(demo.round);
  if (round !== demo.round) {
    setRound(demo.round);
    setStep(0);
  }
  useLoop(demo, {
    every,
    first: Math.min(first, 1500),
    onStep: (n) => setStep(n),
  });
  const frame = demo.reduced ? loopFrame(settled, frames) : loopFrame(step, frames);
  // oxlint-disable-next-line react/refs -- the ref is handed to the element as its ref prop, not read while rendering
  return createElement(as, { ...rest, ref, "data-frame": frame }, children(frame, demo));
}
