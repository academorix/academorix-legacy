import type { AssistantGuide } from "@academorix/api";
import { GuidePlanWire, isUiRouteId } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useState } from "react";

import { routePath } from "@/components/platform/ui-tools/registry";
import { useI18n } from "@/components/i18n/i18n";

import { GuidePlayer, type GuideLabels } from "./guide-player";
import type { PlayerStep } from "./guide-player-model";

/*
 * Plays AI guides and saved guides (plan ai-full-scope §15) with the one guide player. An answer's
 * guide block (or a saved guide) asks for it with `startGuide(guide)`; the host checks the shape
 * again (`GuidePlanWire`), maps route ids to console paths through the UI registry and anchors to
 * `data-guide-id` elements, and plays it. Nothing in a guide is a URL or a selector the model
 * wrote: route ids and manifest anchors only.
 */

export const START_GUIDE_EVENT = "academorix:start-guide";

/** Ask the host to play a guide. */
export function startGuide(guide: AssistantGuide) {
  window.dispatchEvent(new CustomEvent(START_GUIDE_EVENT, { detail: { guide } }));
}

/** A guide's steps as the player shows them (pure; `scripts/__tests__/guide-player.test.mjs`). */
export function guideSteps(
  guide: AssistantGuide,
  t: (key: string, fallback: string) => string,
  goTo: (place: string) => string,
): PlayerStep[] {
  return guide.steps.flatMap((s): PlayerStep[] => {
    const path = s.route && isUiRouteId(s.route) ? routePath(s.route) : null;
    if (s.kind === "navigate") {
      if (!path) return [];
      const place = t(`assistant.ui.route.${s.route}`, s.route ?? "");
      return [{ kind: "navigate", path, title: goTo(place) }];
    }
    const label = s.labelKey ? t(s.labelKey, "") : "";
    return [
      {
        kind: s.kind,
        path,
        anchor: s.anchor ?? null,
        title: s.text || label,
        ...(s.text && label ? { body: label } : {}),
      },
    ];
  });
}

export function GuideHost() {
  const { t } = useI18n();
  const [guide, setGuide] = useState<AssistantGuide | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const on = (e: Event) => {
      const parsed = GuidePlanWire.safeParse((e as CustomEvent).detail?.guide);
      if (!parsed.success) return;
      setGuide(parsed.data as AssistantGuide);
      setRun((n) => n + 1);
    };
    window.addEventListener(START_GUIDE_EVENT, on);
    return () => window.removeEventListener(START_GUIDE_EVENT, on);
  }, []);

  const steps = useMemo(
    () =>
      guide
        ? guideSteps(
            guide,
            (k, f) => t.dynamic(k, f),
            (place) => t("console.guides.goTo", { place }),
          )
        : [],
    [guide, t],
  );
  const labels: GuideLabels = useMemo(
    () => ({
      back: t("console.guides.back"),
      next: t("console.guides.next"),
      done: t("console.guides.done"),
      later: t("console.guides.later"),
      progress: (n, total) => t("console.guides.progress", { n, total }),
    }),
    [t],
  );
  const end = useCallback(() => setGuide(null), []);
  if (!guide || !steps.length) return null;
  return <GuidePlayer key={run} labels={labels} steps={steps} testId="guide-player" onEnd={end} />;
}
