import { skillLabelKey, skillValueDisplay, type SkillChallengeKind } from "@academorix/domain";

import { formatNumber } from "@/src/functions/format.function";
import type { useI18n } from "@/src/components/i18n/i18n";

/*
 * Skills challenge words for the app (AI scope wave 2). Labels vary by sport through
 * `skillLabelKey` (football's keep-ups are "juggling"), never through an `if` on the sport.
 */

type T = ReturnType<typeof useI18n>["t"];
type Key = Parameters<T>[0];

export const skillKindLabel = (t: T, sportKey: string, kind: string) =>
  t(`mobile.skills.kind.${skillLabelKey(sportKey, kind as SkillChallengeKind)}` as Key);

export function skillValueText(t: T, unit: "count" | "s", value: number | null): string {
  if (value === null) return "—";
  const d = skillValueDisplay(unit, value);
  const n = formatNumber(d.value, { maximumFractionDigits: d.decimals });
  return unit === "s" ? t("mobile.skills.seconds", { value: n }) : n;
}

export const skillStatusLabel = (t: T, status: string) =>
  t(`mobile.skills.status.${status}` as Key);

export const skillFlagLabel = (t: T, flag: string) => t(`mobile.skills.flag.${flag}` as Key);

export const skillStatusTone = (status: string) =>
  status === "scored"
    ? ("success" as const)
    : status === "needs_review"
      ? ("warning" as const)
      : status === "rejected" || status === "failed"
        ? ("danger" as const)
        : ("neutral" as const);
