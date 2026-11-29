import { TRIAL_STAGE_LABEL, type TrialStage } from "@academorix/api";
import { useMemo } from "react";

import { useI18n } from "@/components/i18n/i18n";

import type { TrialMove } from "./move-rules";

/*
 * Trials board wording from the catalog: the stage names (`TRIAL_STAGE_LABEL` stays the
 * English fallback) and why a move is refused (keyed by the refusal's `code`).
 */
export function useTrialLabels() {
  const { t } = useI18n();
  return useMemo(
    () => ({
      stage: (s: TrialStage) =>
        t.dynamic(`console.enrollment.trials.stage.${s}`, TRIAL_STAGE_LABEL[s]),
      why: (m: Extract<TrialMove, { kind: "blocked" }>) =>
        t.dynamic(`console.enrollment.trials.blocked.${m.code}`, m.why),
    }),
    [t],
  );
}
