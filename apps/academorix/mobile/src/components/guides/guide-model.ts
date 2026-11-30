/*
 * Mobile guide player rules (plan ai-full-scope §15), pure for guide-model.test.ts — the same rules
 * as the console's player (apps/academorix/console/src/components/walkthroughs/guide-player-model.ts): Back / Next /
 * Later, a step on another screen waits for the route then its anchor, an anchor that never shows
 * gives a centred bubble (Next then works), and a press step goes on only on the person's press.
 */

export type GuideStepKind = "navigate" | "spotlight" | "wait_for_action";

export interface MobileGuideStep {
  kind: GuideStepKind;
  /** The expo-router pathname the step lives on (null: the current screen). */
  pathname: string | null;
  anchor?: string | null;
  title: string;
  body?: string;
}

export interface GuideState {
  index: number;
  phase: "route" | "anchor" | "shown";
  missing?: boolean;
  ended: null | "done" | "later";
}

export type GuideEvent =
  | { type: "next" }
  | { type: "back" }
  | { type: "later" }
  | { type: "routeReady" }
  | { type: "anchorFound" }
  | { type: "anchorMissing" }
  | { type: "anchorPressed" };

export const ANCHOR_WAIT_MS = 2500;

function entry(step: MobileGuideStep | undefined, pathname: string): GuideState["phase"] {
  if (!step) return "shown";
  if (step.pathname && step.pathname !== pathname) return "route";
  if (step.kind === "navigate") return "shown";
  return step.anchor ? "anchor" : "shown";
}

export function startGuide(steps: readonly MobileGuideStep[], pathname: string): GuideState {
  return { index: 0, phase: entry(steps[0], pathname), ended: steps.length ? null : "done" };
}

export function guideReducer(
  steps: readonly MobileGuideStep[],
  s: GuideState,
  e: GuideEvent,
  pathname: string,
): GuideState {
  if (s.ended) return s;
  const step = steps[s.index];
  const go = (index: number): GuideState =>
    index >= steps.length
      ? { ...s, ended: "done" }
      : { index, phase: entry(steps[index], pathname), ended: null };
  switch (e.type) {
    case "later":
      return { ...s, ended: "later" };
    case "back":
      return s.index > 0 ? go(s.index - 1) : s;
    case "next":
      if (step?.kind === "wait_for_action" && !s.missing) return s;
      return go(s.index + 1);
    case "routeReady":
      return s.phase === "route"
        ? { ...s, phase: step?.kind !== "navigate" && step?.anchor ? "anchor" : "shown" }
        : s;
    case "anchorFound":
      return s.phase === "anchor" ? { ...s, phase: "shown", missing: false } : s;
    case "anchorMissing":
      return s.phase === "anchor" ? { ...s, phase: "shown", missing: true } : s;
    case "anchorPressed":
      return step?.kind === "wait_for_action" && s.phase === "shown" ? go(s.index + 1) : s;
  }
}
