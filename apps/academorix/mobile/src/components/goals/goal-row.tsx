import type { GoalView } from "@academorix/api";
import { isolate } from "@academorix/i18n";
import { ChevronRight, Heart } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

import { GoalRing } from "./goal-ring";
import { goalChip, isoDay, TYPE_KEY, typeLine } from "./labels";

/** The pace (active) or status chip, in words and with an icon. */
export function GoalChip({ goal }: { goal: Pick<GoalView, "status" | "progress"> }) {
  const { t } = useI18n();
  const c = goalChip(goal);
  return <Pill label={t(c.key)} tone={c.tone} icon={c.icon} />;
}

/**
 * One goal in a list: a stripe row in the goal's programme with the ring (fills once), title,
 * type · target name, due date and the pace / status chip. Under `numbersHidden` the target
 * summary ("20m sprint 3.6 → 3.2 s") is null and is simply not shown; nothing here prints a
 * percentage.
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
  const what = goal.targetSummary
    ? `${type} · ${isolate(goal.targetSummary)}`
    : typeLine(type, goal.targetLabel);
  const who = showAthlete
    ? `${goal.athleteName}${goal.teamName ? ` · ${goal.teamName}` : ""}`
    : null;
  return (
    <StripeRow
      testID={`goals.item.${goal.id}`}
      programme={programmeOf(goal.sport)}
      title={memberText(goal.title)}
      subtitle={[who, what, dueLine].filter(Boolean).join("\n")}
      subtitleLines={who ? 3 : 2}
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
      leading={<GoalRing goal={goal} size={40} />}
      trailing={
        <View className="items-end gap-1.5">
          <GoalChip goal={goal} />
          <View className="flex-row items-center gap-2">
            {goal.cheers > 0 ? (
              <View className="flex-row items-center gap-0.5">
                <Icon as={Heart} size={12} color="muted" />
                <Text className="font-body text-xs text-muted">{goal.cheers}</Text>
              </View>
            ) : null}
            <Icon as={ChevronRight} mirror size={16} color="muted" />
          </View>
        </View>
      }
    />
  );
}
