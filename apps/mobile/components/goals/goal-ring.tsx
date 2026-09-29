import type { GoalView } from "@academorix/api";
import { ProgressCircle } from "heroui-native-pro";
import { View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useT } from "@/lib/i18n";

import { pctOf, TYPE_ICON, TYPE_KEY } from "./labels";

/**
 * The goal's progress ring (HeroUI Pro `ProgressCircle`) with the type icon in the middle.
 * It never prints a figure: under `numbersHidden` the bar's fraction is all the athlete and
 * family may see, and the ring is the same everywhere so no surface leaks a number by
 * accident. Screen readers get the type and the state in words ("Skill goal, achieved").
 */
export function GoalRing({
  goal,
  size = 52,
}: {
  goal: Pick<GoalView, "type" | "status" | "progress" | "numbersHidden">;
  size?: number;
}) {
  const t = useT();
  const pct = Math.round(pctOf(goal) * 100);
  const color =
    goal.status === "achieved"
      ? "success"
      : goal.status === "active" && goal.progress.pace === "overdue"
        ? "danger"
        : goal.status === "active" && goal.progress.pace === "behind"
          ? "warning"
          : "accent";
  const muted =
    goal.status === "proposed" || goal.status === "dropped" || goal.status === "declined";
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("mobile.goals.ring", { type: t(TYPE_KEY[goal.type]) })}
      // Hidden numbers: not even the screen reader gets a figure — the chip says the pace.
      accessibilityValue={goal.numbersHidden ? undefined : { min: 0, max: 100, now: pct }}
      style={{ width: size, height: size }}
      className="items-center justify-center"
    >
      <ProgressCircle
        value={pct}
        size={size}
        color={color}
        isDisabled={muted}
        animation="disable-all"
        style={{ position: "absolute" }}
      >
        <ProgressCircle.Indicator
          strokeWidth={Math.max(4, Math.round(size / 11))}
          // Nothing done yet: the track only, no round-capped dot at the top.
          fillColor={pct === 0 ? "transparent" : undefined}
        />
      </ProgressCircle>
      <Icon as={TYPE_ICON[goal.type]} size={Math.round(size * 0.38)} color="foreground" />
    </View>
  );
}
