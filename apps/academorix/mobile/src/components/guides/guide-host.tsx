import type { AssistantGuide } from "@academorix/api";
import { GuidePlanWire, isUiRouteId, type Persona } from "@academorix/domain";
import { useCallback, useEffect, useState } from "react";

import { mobileRoute } from "@/src/functions/ui-tools/registry.function";

import type { MobileGuideStep } from "./guide-model";
import { GuidePlayer, useGuideLabels } from "./guide-player";

/*
 * Plays guides over the whole app (mounted once in the root layout): a screen's own tour
 * (`playGuide`, Settings → Replay tours), and AI / saved guides (`playAssistantGuide`): their route
 * ids map to expo-router pathnames through the UI registry for the person's persona, their anchors
 * to `GuideTarget`s. Nothing in a guide is a URL or a selector the model wrote.
 */

type Listener = (steps: readonly MobileGuideStep[]) => void;
const listeners = new Set<Listener>();

/** Play a guide made of mobile steps. */
export function playGuide(steps: readonly MobileGuideStep[]) {
  listeners.forEach((l) => l(steps));
}

/** An AI or saved guide's steps on mobile (pure; drops what the persona's app has no screen for). */
export function assistantGuideSteps(
  guide: AssistantGuide,
  persona: Persona | null,
  t: (key: string) => string,
  goTo: (place: string) => string,
): MobileGuideStep[] {
  const parsed = GuidePlanWire.safeParse(guide);
  if (!parsed.success) return [];
  return parsed.data.steps.flatMap((s): MobileGuideStep[] => {
    const target = s.route && isUiRouteId(s.route) ? mobileRoute(s.route, persona) : null;
    if (s.kind === "navigate") {
      if (!target) return [];
      return [
        {
          kind: "navigate",
          pathname: target.pathname,
          title: goTo(t(`assistant.ui.route.${s.route}`)),
        },
      ];
    }
    const label = s.labelKey ? t(s.labelKey) : "";
    return [
      {
        kind: s.kind,
        pathname: target?.pathname ?? null,
        anchor: s.anchor ?? null,
        title: s.text || label,
        ...(s.text && label ? { body: label } : {}),
      },
    ];
  });
}

export function GuideHost() {
  const labels = useGuideLabels();
  const [run, setRun] = useState<{ n: number; steps: readonly MobileGuideStep[] } | null>(null);
  useEffect(() => {
    const l: Listener = (steps) => setRun((r) => ({ n: (r?.n ?? 0) + 1, steps }));
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  const end = useCallback(() => setRun(null), []);
  if (!run || !run.steps.length) return null;
  return <GuidePlayer key={run.n} labels={labels} steps={run.steps} onEnd={end} />;
}
