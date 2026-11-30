/**
 * The landing's motion kit, one entry (ui.md 5g.11 "Kit", ACA-2385 part B). Everything that moves
 * on the web landing comes from here; the oxlint guard (.oxlintrc.jsonc, override on
 * apps/academorix/landing/src/components/**) refuses a private IntersectionObserver, a setInterval loop or a motion
 * library import anywhere else. The live catalogue of every pattern: /internal/motion.
 *
 * One runtime, no second one: the CSS primitives are driven by the page's `MotionRuntime`
 * (./motion-client, ./enter-client, src/styles/land/motion.css and enter.css), and the client pieces
 * below sit on the one in-view rule (./in-view). Timings come from the one token source
 * (./motion-tokens mirrors the brand CSS).
 *
 * | Piece | Kind | What |
 * | --- | --- | --- |
 * | `useDemoInView`, `useLoop` | hooks | the in-view rule (25 % or 200 px, never on mount) and the loop |
 * | `Reveal` | server | a one-time entrance (up 18 px and in), once per page view |
 * | `Stagger`, `Fan` | server | a row of cards rising 60 ms apart / fanning out from a stack |
 * | `Wipe`, `Land`, `Mark`, `Roll`, `Rise`, `Runner`, `LiveMoment` | server | the lab's primitives |
 * | `LoopDemo` | client | a looped product demo in frames: first change within 1.5 s, loops while visible |
 * | `LoopStage` | client | a looped demo whose moves are the page's CSS keyframes (the add-on heroes) |
 * | `Typewriter` | client | a line typed in on entry |
 * | `CountUp` | client | a number counted to its value on entry |
 * | `Presence` | client | a panel in and out with height and opacity (instant under reduced motion) |
 * | `PRESS` | class | the press: cards sink to --press-scale and spring back |
 *
 * Hooks and client pieces are for client components; a server component uses the server pieces and
 * puts a client piece in its tree like any other component.
 */
export {
  FIRST_CHANGE_MS,
  IN_VIEW_PX,
  IN_VIEW_RATIO,
  IN_VIEW_STEPS,
  meetsInView,
  useDemoInView,
  useLoop,
  useReducedMotion,
  useTabHidden,
  watchInView,
  type DemoInView,
  type DemoInViewOptions,
  type LoopOptions,
} from "./in-view";
export {
  Fan,
  Land,
  LiveMoment,
  Mark,
  MotionRuntime,
  PRESS,
  Rise,
  RiseBar,
  Roll,
  Runner,
  Stagger,
  Wipe,
  WipeBars,
  motion,
  type MotionToken,
} from "./motion";
export * from "./motion-tokens";
export {
  KIT_TIMINGS,
  countValue,
  graphemes,
  loopFrame,
  presenceMs,
  presenceNext,
  typeDelays,
  typedText,
  type PresencePhase,
} from "./motion-kit-core";
export { Reveal } from "./reveal";
export { LoopDemo } from "./loop-demo";
export { LoopStage } from "./loop-stage";
export { Typewriter } from "./typewriter";
export { CountUp } from "./count-up";
export { Presence } from "./presence";
