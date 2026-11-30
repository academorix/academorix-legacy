import { isNotAvailable, type SkillChallengeView, type SkillTeamView } from "@academorix/api";
import { useFlag, useSkillTeams, useTeamSkillChallenges } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { ReadSection } from "@/src/components/development/read-section";
import { skillKindLabel } from "@/src/components/skills/labels";
import { AiMark } from "@/src/components/ui/ai-mark";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Skills challenges (AI scope wave 2; behind `video.skillsChallenges`): the teams the person
 * coaches (set a challenge) and the teams their child plays on (record an attempt). The server
 * answers who coaches what and whose children are whose; this screen only shows it. A poster in
 * the first team's programme opens it; each team's challenges are stripe rows in that programme.
 */
export default function SkillsHome() {
  const { t } = useI18n();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillTeams(on);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.skills.title")}
        illustration="onboarding"
        title={t("mobile.skills.off.title")}
        description={t("mobile.skills.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.skills")}>
      {(teams) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.skills.title") }} />
          <ToneGlow testID="skills.glow" programme={teams[0]?.sportKey} />
          <HeroPoster
            index={0}
            testID="skills.poster"
            programme={teams[0]?.sportKey}
            eyebrow={t("mobile.skills.posterEyebrow")}
            title={t("mobile.skills.title")}
          />
          {teams.length === 0 ? (
            <Empty
              illustration="onboarding"
              title={t("mobile.skills.noTeams.title")}
              description={t("mobile.skills.noTeams.body")}
            />
          ) : (
            teams.map((team, i) => (
              <Rise key={team.id} index={i + 1}>
                <TeamSection team={team} />
              </Rise>
            ))
          )}
          <Rise index={teams.length + 1}>
            <View className="flex-row items-start gap-2 px-1">
              <AiMark size={12} />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.skills.howNote")}
              </Text>
            </View>
          </Rise>
        </Screen>
      )}
    </QueryState>
  );
}

function TeamSection({ team }: { team: SkillTeamView }) {
  const { t } = useI18n();
  const q = useTeamSkillChallenges(team.id);
  const own = team.own.map((o) => memberText(o.firstName)).join(", ");
  return (
    <Section title={memberText(team.name)} pictogram="report">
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
        <Empty compact pictogram="session" title={t("mobile.skills.noChallenges")} />
      ) : isNotAvailable(q.error) ? null : (
        // Loading, failed or paused: never "No challenges yet" before the read answers.
        <ReadSection
          query={q}
          title={t("mobile.development.state.challengesFailed")}
          testID={`skills.team.${team.id}.challenges`}
          rows={1}
        />
      )}
      {team.coach ? (
        <Button
          variant="secondary"
          testID={`skills.new.${team.id}`}
          className="min-h-11"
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
    <StripeRow
      testID={`skills.challenge.${c.id}`}
      programme={programmeOf(c.sportKey)}
      title={label}
      subtitle={t("mobile.skills.rowMeta", { ranked: c.ranked })}
      subtitleLines={2}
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
      trailing={
        <View className="flex-row flex-wrap items-center justify-end gap-1.5">
          {c.toReview > 0 ? (
            <Pill label={t("mobile.skills.toReview", { count: c.toReview })} tone="warning" />
          ) : null}
          <Pill
            label={open ? t("mobile.skills.open") : t("mobile.skills.closed")}
            tone={open ? "success" : "neutral"}
          />
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
