import type { GoalView } from "@academorix/api";
import { useThemeColor } from "heroui-native";

import { Icon } from "@/src/components/ui/icon";
import { ProgressRing, type ProgressRingSize } from "@/src/components/ui/progress-ring";
import { useT } from "@/src/components/i18n/i18n";

import { pctOf, TYPE_ICON, TYPE_KEY } from "./labels";

/** The kit's ring sizes: the nearest of 40, 64 and 96 for the size a caller asks for. */
function ringSize(size: number): ProgressRingSize {
  return size <= 44 ? 40 : size <= 72 ? 64 : 96;
}

/**
 * The goal's progress ring (the kit's `ProgressRing`: it fills once) with the type icon in the
 * middle. It never prints a figure: under `numbersHidden` the bar's fraction is all the athlete
 * and family may see, so the ring gives no value to assistive tech either and the same ring is
 * used everywhere, so no surface leaks a number by accident. Screen readers get the type and the
 * state in words ("Skill goal"); the chip beside the ring says the pace. The ring's colour
 * follows the pace (achieved, overdue, behind), never the only signal: the chip carries a word.
 */
export function GoalRing({
  goal,
  size = 64,
}: {
  goal: Pick<GoalView, "type" | "status" | "progress" | "numbersHidden">;
  size?: number;
}) {
  const t = useT();
  const [success, warning, danger, accent, muted] = useThemeColor([
    "success",
    "warning",
    "danger",
    "accent",
    "muted",
  ]);
  const pct = Math.round(pctOf(goal) * 100);
  const colour =
    goal.status === "achieved"
      ? success
      : goal.status === "active" && goal.progress.pace === "overdue"
        ? danger
        : goal.status === "active" && goal.progress.pace === "behind"
          ? warning
          : goal.status === "proposed" || goal.status === "dropped" || goal.status === "declined"
            ? muted
            : accent;
  const px = ringSize(size);
  return (
    <ProgressRing
      value={pct}
      color={colour}
      size={px}
      label={t("mobile.goals.ring", { type: t(TYPE_KEY[goal.type]) })}
      // Hidden numbers: not even the screen reader gets a figure; the chip says the pace.
      valueHidden={goal.numbersHidden}
    >
      <Icon as={TYPE_ICON[goal.type]} size={Math.round(px * 0.38)} color="foreground" />
    </ProgressRing>
  );
}
