import { useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight, Target } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { StripeRow } from "@/components/ui/stripe-row";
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
    <StripeRow
      testID="goals.team.link"
      stripe={false}
      title={t("mobile.goals.team.title")}
      subtitle={subtitle}
      subtitleLines={2}
      accessibilityLabel={`${t("mobile.goals.team.title")}, ${subtitle}`}
      onPress={() => router.push({ pathname: "/goals/team", params: teamId ? { teamId } : {} })}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="size-11 items-center justify-center rounded-md bg-surface-secondary"
        >
          <Icon as={Target} size={22} />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-2">
          {o && o.proposals.length ? (
            <Pill
              label={t("mobile.goals.team.toReview", { count: o.proposals.length })}
              tone="warning"
            />
          ) : null}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
