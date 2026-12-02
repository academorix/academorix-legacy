import { useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Target } from "lucide-react-native";

import { Icon } from "@/src/components/ui/icon";
import { LinkCard } from "@/src/components/ui/link-card";
import { Pill } from "@/src/components/ui/pill";
import { useT } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

/**
 * Coach entry to the team Goals list — on the Roster tab (every team) and on a team page (that
 * team). Shows what needs a decision: proposals waiting, and goals behind.
 */
export function TeamGoalsLink({ teamId = null }: { teamId?: Id<"team"> | null }) {
  // Offered only while goals is on (the server refuses it while off).
  return useModuleOn("goals") ? <TeamGoalsLinkBody teamId={teamId} /> : null;
}

function TeamGoalsLinkBody({ teamId }: { teamId: Id<"team"> | null }) {
  const t = useT();
  const q = useTeamGoals({ teamId });
  const o = q.data;
  const subtitle = o
    ? t("mobile.goals.team.summary", { proposals: o.proposals.length, behind: o.behind })
    : t("mobile.goals.team.loading");
  return (
    <LinkCard
      testID="goals.team.link"
      title={t("mobile.goals.team.title")}
      description={subtitle}
      descriptionLines={2}
      accessibilityLabel={`${t("mobile.goals.team.title")}, ${subtitle}`}
      onPress={() => router.push({ pathname: "/goals/team", params: teamId ? { teamId } : {} })}
      tile
      leading={<Icon as={Target} size={22} />}
      trailing={
        o && o.proposals.length ? (
          <Pill
            label={t("mobile.goals.team.toReview", { count: o.proposals.length })}
            tone="warning"
          />
        ) : null
      }
    />
  );
}
