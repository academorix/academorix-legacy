import type { SkillChallengeView, SkillTeamView } from "@academorix/api";
import { useFlag, useSkillTeams, useTeamSkillChallenges } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button, PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { skillKindLabel } from "@/components/skills/labels";
import { AiMark } from "@/components/ui/ai-mark";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/**
 * Skills challenges (AI scope wave 2; behind `video.skillsChallenges`): the teams the person
 * coaches (set a challenge) and the teams their child plays on (record an attempt). The server
 * answers who coaches what and whose children are whose; this screen only shows it.
 */
export default function SkillsHome() {
  const { t } = useI18n();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillTeams(on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.skills.title") }} />
        <Empty
          pictogram="report"
          title={t("mobile.skills.off.title")}
          description={t("mobile.skills.off.body")}
        />
      </Screen>
    );
  return (
    <QueryState query={q}>
      {(teams) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.skills.title") }} />
          {teams.length === 0 ? (
            <Empty
              pictogram="report"
              title={t("mobile.skills.noTeams.title")}
              description={t("mobile.skills.noTeams.body")}
            />
          ) : (
            teams.map((team) => <TeamSection key={team.id} team={team} />)
          )}
          <View className="flex-row items-start gap-2 px-1">
            <AiMark size={12} />
            <Text className="flex-1 font-body text-xs text-muted">
              {t("mobile.skills.howNote")}
            </Text>
          </View>
        </Screen>
      )}
    </QueryState>
  );
}

function TeamSection({ team }: { team: SkillTeamView }) {
  const { t } = useI18n();
  const q = useTeamSkillChallenges(team.id);
  const own = team.own.map((o) => o.firstName).join(", ");
  return (
    <Section title={team.name} pictogram="report">
      {own ? (
        <Text className="font-body text-sm text-muted">
          {t("mobile.skills.forChildren", { names: own })}
        </Text>
      ) : null}
      {q.data?.challenges.length ? (
        <View className="gap-2">
          {q.data.challenges.map((c) => (
            <ChallengeRow key={c.id} c={c} />
          ))}
        </View>
      ) : q.data ? (
        <Text className="font-body text-sm text-muted">{t("mobile.skills.noChallenges")}</Text>
      ) : null}
      {team.coach ? (
        <Button
          variant="secondary"
          testID={`skills.new.${team.id}`}
          accessibilityLabel={t("mobile.skills.newA11y", { team: team.name })}
          onPress={() =>
            router.push({ pathname: "/development/skills/new", params: { teamId: team.id } })
          }
        >
          <Button.Label>{t("mobile.skills.new")}</Button.Label>
        </Button>
      ) : null}
    </Section>
  );
}

function ChallengeRow({ c }: { c: SkillChallengeView }) {
  const { t } = useI18n();
  const label = skillKindLabel(t, c.sportKey, c.kind);
  const open = c.status === "open";
  return (
    <PressableFeedback
      testID={`skills.challenge.${c.id}`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.skills.challengeA11y", {
        name: label,
        state: open ? t("mobile.skills.open") : t("mobile.skills.closed"),
      })}
      onPress={() =>
        router.push({
          pathname: "/development/skills/[challengeId]",
          params: { challengeId: c.id },
        })
      }
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">{label}</Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.skills.rowMeta", { ranked: c.ranked })}
        </Text>
      </View>
      {c.toReview > 0 ? (
        <Pill label={t("mobile.skills.toReview", { count: c.toReview })} tone="warning" />
      ) : null}
      <Pill
        label={open ? t("mobile.skills.open") : t("mobile.skills.closed")}
        tone={open ? "success" : "neutral"}
      />
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
