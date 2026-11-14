import type { SkillAttemptView, SkillBoardRow } from "@academorix/api";
import {
  useCloseSkillChallenge,
  useDeleteSkillAttempt,
  useFlag,
  useReviewSkillAttempt,
  useSkillChallenge,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Alert, Text, View } from "react-native";

import {
  skillFlagLabel,
  skillKindLabel,
  skillStatusLabel,
  skillStatusTone,
  skillValueText,
} from "@/components/skills/labels";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { AiMark } from "@/components/ui/ai-mark";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * One skills challenge: the family records an attempt for their child (only with a skills
 * challenges consent) and sees their own results and rank — other children are anonymous unless the academy
 * shows names and their family agreed; the coach sees the whole team, checks the attempts the
 * worker was unsure about and can close the challenge. The server applies every rule.
 */
export default function SkillChallengeScreen() {
  const { t } = useI18n();
  const { challengeId } = useLocalSearchParams<{ challengeId: string }>();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillChallenge(challengeId as Id<"skillChallenge">, on);
  const close = useCloseSkillChallenge();
  const { toast } = useToast();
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
      {(d) => {
        const c = d.challenge;
        const label = skillKindLabel(t, c.sportKey, c.kind);
        const toReview = d.attempts.filter((x) => x.status === "needs_review");
        const askClose = () => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          Alert.alert(t("mobile.skills.closeTitle"), t("mobile.skills.closeBody"), [
            { text: t("mobile.skills.cancel"), style: "cancel" },
            {
              text: t("mobile.skills.close"),
              style: "destructive",
              onPress: () => {
                close.mutate(
                  { id: c.id },
                  {
                    onSuccess: () => toastSuccess(toast, t("mobile.skills.closedToast")),
                    onError: (e) => toastFailure(toast, t("mobile.skills.closeFailed"), e),
                  },
                );
              },
            },
          ]);
        };
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: label }} />
            <View className="gap-1">
              <Text className="font-body text-sm text-muted">{d.team.name}</Text>
              {c.note ? (
                <Text className="font-body text-base text-foreground">{c.note}</Text>
              ) : null}
            </View>

            {c.status === "open" && d.recorders.length ? (
              <Section title={t("mobile.skills.recordTitle")} pictogram="report">
                {d.recorders.map((r) =>
                  r.consented ? (
                    <Button
                      key={r.athleteId}
                      testID={`skills.record.${r.athleteId}`}
                      accessibilityLabel={t("mobile.skills.recordA11y", { name: r.firstName })}
                      onPress={() =>
                        router.push({
                          pathname: "/development/skills/record",
                          params: { challengeId: c.id, athleteId: r.athleteId },
                        })
                      }
                    >
                      <Button.Label>
                        {t("mobile.skills.recordFor", { name: r.firstName })}
                      </Button.Label>
                    </Button>
                  ) : (
                    <Card key={r.athleteId} className="gap-2">
                      <Text className="font-body text-sm text-foreground">
                        {t("mobile.skills.needsConsent", { name: r.firstName })}
                      </Text>
                      <Button
                        variant="secondary"
                        accessibilityLabel={t("mobile.skills.openConsent")}
                        onPress={() => router.push("/consent")}
                      >
                        <Button.Label>{t("mobile.skills.openConsent")}</Button.Label>
                      </Button>
                    </Card>
                  ),
                )}
              </Section>
            ) : null}

            {d.coach && toReview.length ? (
              <Section title={t("mobile.skills.reviewTitle")} pictogram="report">
                {toReview.map((x) => (
                  <ReviewCard key={x.id} x={x} unit={c.unit} />
                ))}
              </Section>
            ) : null}

            <Section title={t("mobile.skills.boardTitle")} pictogram="report">
              <Text className="font-body text-xs text-muted">
                {d.coach
                  ? t("mobile.skills.boardCoach")
                  : d.showNames
                    ? t("mobile.skills.boardNamesOn")
                    : t("mobile.skills.boardNamesOff")}
              </Text>
              {d.leaderboard.length === 0 ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.skills.boardEmpty")}
                </Text>
              ) : (
                <Card className="gap-3">
                  {d.leaderboard.map((r, i) => (
                    <BoardRow key={`${r.rank}-${i}`} r={r} unit={c.unit} />
                  ))}
                </Card>
              )}
            </Section>

            {d.attempts.length ? (
              <Section title={t("mobile.skills.attemptsTitle")} pictogram="report">
                {d.attempts.map((x) => (
                  <AttemptCard key={x.id} x={x} unit={c.unit} />
                ))}
              </Section>
            ) : null}

            {d.coach && c.status === "open" ? (
              <Button
                variant="danger-soft"
                onPress={askClose}
                accessibilityLabel={t("mobile.skills.close")}
              >
                <Button.Label>{t("mobile.skills.close")}</Button.Label>
              </Button>
            ) : null}

            <View className="flex-row items-start gap-2 px-1">
              <AiMark size={12} />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.skills.howNote")}
              </Text>
            </View>
          </Screen>
        );
      }}
    </QueryState>
  );
}

function BoardRow({ r, unit }: { r: SkillBoardRow; unit: "count" | "s" }) {
  const { t } = useI18n();
  const name = r.name ?? t("mobile.skills.anonymous", { rank: r.rank });
  const value = skillValueText(t, unit, r.value);
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.skills.boardRowA11y", { rank: r.rank, name, value })}
      className="flex-row items-center gap-3"
    >
      <DataNum className="w-8 text-base">{String(r.rank)}</DataNum>
      <Text
        className={`flex-1 font-body text-sm ${r.own ? "font-body-semibold text-foreground" : "text-foreground"}`}
      >
        {name}
      </Text>
      {r.own ? <Pill label={t("mobile.skills.yours")} tone="neutral" icon={null} /> : null}
      <DataNum className="text-base">{value}</DataNum>
    </View>
  );
}

function AttemptCard({ x, unit }: { x: SkillAttemptView; unit: "count" | "s" }) {
  const { t } = useI18n();
  const del = useDeleteSkillAttempt();
  const { toast } = useToast();
  const askDelete = () =>
    Alert.alert(t("mobile.skills.deleteTitle"), t("mobile.skills.deleteBody"), [
      { text: t("mobile.skills.cancel"), style: "cancel" },
      {
        text: t("mobile.skills.delete"),
        style: "destructive",
        onPress: () =>
          del.mutate(
            { id: x.id },
            {
              onSuccess: () => toastSuccess(toast, t("mobile.skills.deleted")),
              onError: (e) => toastFailure(toast, t("mobile.skills.deleteFailed"), e),
            },
          ),
      },
    ]);
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-body-semibold text-sm text-foreground">{x.athleteName}</Text>
        <DataNum className="text-lg">{skillValueText(t, unit, x.value)}</DataNum>
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill label={skillStatusLabel(t, x.status)} tone={skillStatusTone(x.status)} />
        {x.clipState === "purged" ? (
          <Text className="font-body text-xs text-muted">{t("mobile.skills.clipDeleted")}</Text>
        ) : null}
      </View>
      {x.canDelete ? (
        <Button
          size="sm"
          variant="ghost"
          onPress={askDelete}
          accessibilityLabel={t("mobile.skills.deleteA11y", { name: x.athleteName })}
        >
          <Button.Label>{t("mobile.skills.delete")}</Button.Label>
        </Button>
      ) : null}
    </Card>
  );
}

function ReviewCard({ x, unit }: { x: SkillAttemptView; unit: "count" | "s" }) {
  const { t } = useI18n();
  const review = useReviewSkillAttempt();
  const { toast } = useToast();
  const decide = (decision: "accept" | "reject") =>
    review.mutate(
      { id: x.id, decision },
      {
        onSuccess: () =>
          toastSuccess(
            toast,
            decision === "accept" ? t("mobile.skills.accepted") : t("mobile.skills.rejected"),
          ),
        onError: (e) => toastFailure(toast, t("mobile.skills.reviewFailed"), e),
      },
    );
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-body-semibold text-sm text-foreground">{x.athleteName}</Text>
        <DataNum className="text-lg">{skillValueText(t, unit, x.value)}</DataNum>
      </View>
      <Text className="font-body text-xs text-muted">
        {x.flags.length
          ? x.flags.map((f) => skillFlagLabel(t, f)).join(" · ")
          : t("mobile.skills.lowConfidence")}
      </Text>
      <View className="flex-row gap-2">
        {x.value !== null && x.value > 0 ? (
          <Button
            className="flex-1"
            variant="secondary"
            isDisabled={review.isPending}
            onPress={() => decide("accept")}
            accessibilityLabel={t("mobile.skills.acceptA11y", { name: x.athleteName })}
          >
            <Button.Label>{t("mobile.skills.accept")}</Button.Label>
          </Button>
        ) : null}
        <Button
          className="flex-1"
          variant="danger-soft"
          isDisabled={review.isPending}
          onPress={() => decide("reject")}
          accessibilityLabel={t("mobile.skills.rejectA11y", { name: x.athleteName })}
        >
          <Button.Label>{t("mobile.skills.reject")}</Button.Label>
        </Button>
      </View>
    </Card>
  );
}
