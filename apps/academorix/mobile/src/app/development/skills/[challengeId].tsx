import {
  anySampleResult,
  processedAbroadOf,
  type SkillAttemptView,
  type SkillBoardRow,
} from "@academorix/api";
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
} from "@/src/components/skills/labels";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { AiMark } from "@/src/components/ui/ai-mark";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * One skills challenge: the family records an attempt for their child (only with a skills
 * challenges consent) and sees their own results and rank — other children are anonymous unless the academy
 * shows names and their family agreed; the coach sees the whole team, checks the attempts the
 * worker was unsure about and can close the challenge. The server applies every rule. A poster in
 * the challenge's programme opens it; attempts, checks and the board are stripe rows in that
 * programme, and sections arrive in order.
 */
export default function SkillChallengeScreen() {
  const { t } = useI18n();
  const { challengeId } = useLocalSearchParams<{ challengeId: string }>();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillChallenge(challengeId as Id<"skillChallenge">, on);
  const close = useCloseSkillChallenge();
  const { toast } = useToast();
  const online = useIsOnline();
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
    <QueryState query={q} title={t("mobile.queryState.title.challenge")}>
      {(d) => {
        const c = d.challenge;
        // The one accent action goes to the first child who may record (consent), not to row 0.
        const firstConsented = d.recorders.find((r) => r.consented);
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
            <ToneGlow testID="skills.challenge.glow" programme={c.sportKey} />
            <HeroPoster
              index={0}
              testID="skills.challenge.poster"
              programme={c.sportKey}
              eyebrow={memberText(d.team.name)}
              title={label}
            />
            <Rise index={1} className="gap-2">
              <View className="flex-row flex-wrap items-center gap-2">
                <Pill
                  label={c.status === "open" ? t("mobile.skills.open") : t("mobile.skills.closed")}
                  tone={c.status === "open" ? "success" : "neutral"}
                />
              </View>
              {c.note ? (
                <Text className="font-body text-base text-foreground">{memberText(c.note)}</Text>
              ) : null}
              {/* The board or an attempt holds a score the demo engine made (server's mark). */}
              <SampleResultNotice sample={d.sample || anySampleResult(d.attempts)} />
              {/* Where the board's and the attempts' scores were processed (server's answers). */}
              <ProcessedInNotice processedIn={processedAbroadOf([d, ...d.attempts])} />
            </Rise>

            {!online && (d.coach || d.attempts.some((x) => x.canDelete)) ? (
              <Text
                testID="skills.challenge.offline"
                accessibilityLiveRegion="polite"
                className="px-1 font-body text-xs text-muted"
              >
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}

            {c.status === "open" && d.recorders.length ? (
              <Rise index={2}>
                <Section title={t("mobile.skills.recordTitle")} pictogram="report">
                  {d.recorders.map((r) =>
                    r.consented ? (
                      <Button
                        key={r.athleteId}
                        variant={
                          r.athleteId === firstConsented?.athleteId ? "primary" : "secondary"
                        }
                        testID={`skills.record.${r.athleteId}`}
                        className="min-h-11"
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
                      <StripeRow
                        key={r.athleteId}
                        testID={`skills.consent.${r.athleteId}`}
                        programme={programmeOf(c.sportKey)}
                        title={memberText(r.firstName)}
                        subtitle={t("mobile.skills.needsConsent", { name: r.firstName })}
                        subtitleLines={3}
                      >
                        <Button
                          variant="secondary"
                          testID={`skills.consent.open.${r.athleteId}`}
                          className="min-h-11"
                          accessibilityLabel={t("mobile.skills.openConsent")}
                          onPress={() => router.push("/consent")}
                        >
                          <Button.Label>{t("mobile.skills.openConsent")}</Button.Label>
                        </Button>
                      </StripeRow>
                    ),
                  )}
                </Section>
              </Rise>
            ) : null}

            {d.coach && toReview.length ? (
              <Rise index={3}>
                <Section title={t("mobile.skills.reviewTitle")} pictogram="report">
                  <Text className="px-1 font-body text-xs text-muted">
                    {t("mobile.coachDev.skills.reviewNote")}
                  </Text>
                  {toReview.map((x) => (
                    <ReviewCard key={x.id} x={x} unit={c.unit} programme={c.sportKey} />
                  ))}
                </Section>
              </Rise>
            ) : null}

            <Rise index={4}>
              <Section title={t("mobile.skills.boardTitle")} pictogram="report">
                <Text className="font-body text-xs text-muted">
                  {d.coach
                    ? t("mobile.skills.boardCoach")
                    : d.showNames
                      ? t("mobile.skills.boardNamesOn")
                      : t("mobile.skills.boardNamesOff")}
                </Text>
                {d.leaderboard.length === 0 ? (
                  <Empty
                    compact
                    illustration="onboarding"
                    testID="skills.board.empty"
                    title={t("mobile.skills.boardEmpty")}
                  />
                ) : (
                  <StripeRow
                    testID="skills.board"
                    programme={programmeOf(c.sportKey)}
                    title={t("mobile.skills.boardTitle")}
                  >
                    {d.leaderboard.map((r, i) => (
                      <BoardRow key={`${r.rank}-${i}`} r={r} unit={c.unit} />
                    ))}
                  </StripeRow>
                )}
              </Section>
            </Rise>

            {d.attempts.length ? (
              <Rise index={5}>
                <Section title={t("mobile.skills.attemptsTitle")} pictogram="report">
                  {d.attempts.map((x) => (
                    <AttemptCard key={x.id} x={x} unit={c.unit} programme={c.sportKey} />
                  ))}
                </Section>
              </Rise>
            ) : null}

            {d.coach && c.status === "open" ? (
              <Button
                variant="danger-soft"
                className="min-h-11"
                testID="skills.close"
                isDisabled={close.isPending || !online}
                onPress={askClose}
                accessibilityLabel={t("mobile.skills.close")}
              >
                {close.isPending ? <ButtonSpinner /> : null}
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
        {memberText(name)}
      </Text>
      {r.own ? <Pill label={t("mobile.skills.yours")} tone="neutral" icon={null} /> : null}
      <DataNum className="text-base">{value}</DataNum>
    </View>
  );
}

function AttemptCard({
  x,
  unit,
  programme,
}: {
  x: SkillAttemptView;
  unit: "count" | "s";
  programme: string;
}) {
  const { t } = useI18n();
  const del = useDeleteSkillAttempt();
  const { toast } = useToast();
  const online = useIsOnline();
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
    <StripeRow
      testID={`skills.attempt.${x.id}`}
      programme={programmeOf(programme)}
      title={memberText(x.athleteName)}
      trailing={<DataNum className="text-lg">{skillValueText(t, unit, x.value)}</DataNum>}
    >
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
          className="min-h-11"
          testID={`skills.attempt.delete.${x.id}`}
          isDisabled={del.isPending || !online}
          onPress={askDelete}
          accessibilityLabel={t("mobile.skills.deleteA11y", { name: x.athleteName })}
        >
          {del.isPending ? <ButtonSpinner /> : null}
          <Button.Label>{t("mobile.skills.delete")}</Button.Label>
        </Button>
      ) : null}
    </StripeRow>
  );
}

function ReviewCard({
  x,
  unit,
  programme,
}: {
  x: SkillAttemptView;
  unit: "count" | "s";
  programme: string;
}) {
  const { t } = useI18n();
  const review = useReviewSkillAttempt();
  const { toast } = useToast();
  const online = useIsOnline();
  const decide = (decision: "accept" | "reject") =>
    review.mutate(
      { id: x.id, decision },
      {
        // A sample score (the server's mark) counts on the board only, never on progress.
        onSuccess: (done) =>
          toastSuccess(
            toast,
            decision === "reject"
              ? t("mobile.skills.rejected")
              : done.sample
                ? t("mobile.skills.acceptedSample")
                : t("mobile.skills.accepted"),
          ),
        onError: (e) => toastFailure(toast, t("mobile.skills.reviewFailed"), e),
      },
    );
  return (
    <StripeRow
      testID={`skills.review.${x.id}`}
      programme={programmeOf(programme)}
      title={memberText(x.athleteName)}
      subtitle={
        x.flags.length
          ? x.flags.map((f) => skillFlagLabel(t, f)).join(" · ")
          : t("mobile.skills.lowConfidence")
      }
      subtitleLines={3}
      trailing={<DataNum className="text-lg">{skillValueText(t, unit, x.value)}</DataNum>}
    >
      <View className="flex-row gap-2">
        {x.value !== null && x.value > 0 ? (
          <Button
            className="min-h-11 flex-1"
            variant="secondary"
            testID={`skills.review.accept.${x.id}`}
            isDisabled={review.isPending || !online}
            onPress={() => decide("accept")}
            accessibilityLabel={t("mobile.skills.acceptA11y", { name: x.athleteName })}
          >
            <Button.Label>{t("mobile.skills.accept")}</Button.Label>
          </Button>
        ) : null}
        <Button
          className="min-h-11 flex-1"
          variant="danger-soft"
          testID={`skills.review.reject.${x.id}`}
          isDisabled={review.isPending || !online}
          onPress={() => decide("reject")}
          accessibilityLabel={t("mobile.skills.rejectA11y", { name: x.athleteName })}
        >
          <Button.Label>{t("mobile.skills.reject")}</Button.Label>
        </Button>
      </View>
    </StripeRow>
  );
}
