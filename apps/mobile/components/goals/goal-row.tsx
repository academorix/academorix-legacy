import type { GoalView } from "@academorix/api";
import { isolate } from "@academorix/i18n";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Heart } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";

import { GoalRing } from "./goal-ring";
import { goalChip, isoDay, TYPE_KEY, typeLine } from "./labels";

/** The pace (active) or status chip, in words and with an icon. */
export function GoalChip({ goal }: { goal: Pick<GoalView, "status" | "progress"> }) {
  const { t } = useI18n();
  const c = goalChip(goal);
  return <Pill label={t(c.key)} tone={c.tone} icon={c.icon} />;
}

/**
 * One goal in a list: ring, title, type · target name, due date and the pace / status chip.
 * Under `numbersHidden` the target summary ("20m sprint 3.6 → 3.2 s") is null and is simply
 * not shown; nothing here prints a percentage.
 */
export function GoalRow({
  goal,
  onPress,
  showAthlete = false,
}: {
  goal: GoalView;
  onPress: () => void;
  /** Team lists: lead with the athlete's name. */
  showAthlete?: boolean;
}) {
  const { t, format } = useI18n();
  const due = format.date(isoDay(goal.dueDate), { day: "numeric", month: "short" });
  const chip = t(goalChip(goal).key);
  const type = t(TYPE_KEY[goal.type]);
  const dueLine =
    goal.status === "achieved" && goal.achievedAt
      ? t("mobile.goals.achievedOn", {
          date: format.date(goal.achievedAt, { day: "numeric", month: "short" }),
        })
      : t("mobile.goals.due", { date: due });
  return (
    <PressableFeedback
      testID={`goals.item.${goal.id}`}
      accessibilityRole="button"
      accessibilityLabel={[
        showAthlete ? goal.athleteName : null,
        goal.title,
        `${type}, ${goal.targetLabel}`,
        dueLine,
        chip,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={t("mobile.goals.openHint")}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-3"
    >
      <GoalRing goal={goal} size={52} />
      <View className="flex-1 gap-1">
        {showAthlete ? (
          <Text numberOfLines={1} className="font-body-semibold text-xs text-muted">
            {goal.athleteName}
            {goal.teamName ? ` · ${goal.teamName}` : ""}
          </Text>
        ) : null}
        <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
          {goal.title}
        </Text>
        <Text numberOfLines={1} className="font-body text-xs text-muted">
          {goal.targetSummary
            ? `${type} · ${isolate(goal.targetSummary)}`
            : typeLine(type, goal.targetLabel)}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <GoalChip goal={goal} />
          <Text className="font-body text-xs text-muted">{dueLine}</Text>
          {goal.cheers > 0 ? (
            <View className="flex-row items-center gap-0.5">
              <Icon as={Heart} size={12} color="muted" />
              <Text className="font-body text-xs text-muted">{goal.cheers}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
