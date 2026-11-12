import { useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Target } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useT } from "@/lib/i18n";

/**
 * Coach entry to the team Goals list — on the Roster tab (every team) and on a team page (that
 * team). Shows what needs a decision: proposals waiting, and goals behind.
 */
export function TeamGoalsLink({ teamId = null }: { teamId?: Id<"team"> | null }) {
  const t = useT();
  const q = useTeamGoals({ teamId });
  const o = q.data;
  const subtitle = o
    ? t("mobile.goals.team.summary", { proposals: o.proposals.length, behind: o.behind })
    : t("mobile.goals.team.loading");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${t("mobile.goals.team.title")}, ${subtitle}`}
      onPress={() => router.push({ pathname: "/goals/team", params: teamId ? { teamId } : {} })}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="size-11 items-center justify-center rounded-md bg-surface-secondary">
        <Icon as={Target} size={22} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-heading-semibold text-lg text-foreground">
          {t("mobile.goals.team.title")}
        </Text>
        <Text className="font-body text-sm text-muted">{subtitle}</Text>
      </View>
      {o && o.proposals.length ? (
        <Pill
          label={t("mobile.goals.team.toReview", { count: o.proposals.length })}
          tone="warning"
        />
      ) : null}
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
