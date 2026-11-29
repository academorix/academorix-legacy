import type { ChecklistAnswer, FindingSeverity } from "@academorix/oversight-api";
import {
  Check,
  CircleInfo,
  CircleMinus,
  Clock,
  EyeSlash,
  OctagonXmark,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The two chips of the checklist screens: a finding's severity and an item's answer. They live here, under
 * the checklist components, so the field kit and the typed checklist both use them without importing each
 * other (the field kit re-exports them for the screens that already read them there).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

const SEVERITY: Record<FindingSeverity, { tone: Tone; icon: Icon }> = {
  critical: { tone: "danger", icon: OctagonXmark },
  major: { tone: "warning", icon: TriangleExclamation },
  minor: { tone: "default", icon: CircleInfo },
};

const ANSWER: Record<ChecklistAnswer, { tone: Tone; icon: Icon }> = {
  met: { tone: "success", icon: Check },
  not_met: { tone: "danger", icon: Xmark },
  not_seen: { tone: "default", icon: EyeSlash },
  not_applicable: { tone: "default", icon: CircleMinus },
};

export function SeverityChip({ severity }: { severity: FindingSeverity }) {
  const t = useI18n().t;
  return (
    <StatusChip
      icon={SEVERITY[severity].icon}
      label={t(`oversight.finding.severity.${severity}`)}
      tone={SEVERITY[severity].tone}
    />
  );
}

export function AnswerChip({ answer }: { answer: ChecklistAnswer | null }) {
  const t = useI18n().t;
  if (answer === null)
    return <StatusChip icon={Clock} label={t("oversight.field.answer.none")} tone="default" />;
  return (
    <StatusChip
      icon={ANSWER[answer].icon}
      label={t(`oversight.field.answer.${answer}`)}
      tone={ANSWER[answer].tone}
    />
  );
}
