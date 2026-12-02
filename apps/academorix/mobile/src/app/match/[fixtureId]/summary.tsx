import type { MatchReport } from "@academorix/api";
import {
  useApproveMatchReport,
  useDiscardMatchReport,
  useFlag,
  useGenerateMatchReports,
  useMatchReports,
} from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { AiAction } from "@/src/components/ui/ai-action";
import { AiDraftLabel } from "@/src/components/ui/ai-draft-label";
import { AiThinking } from "@/src/components/ui/ai-thinking";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { VideoReviewEntry } from "@/src/components/video/review-entry";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * After the match (plan ai-full-scope §16, "CoachReport" artboard). Families see the approved report
 * about their own child (a guardian) or themselves (an athlete 18+), in their language when the
 * coach drafted it in it. The team's coaches draft the per-role reports with Academorix AI, edit
 * and approve each one; nothing reaches a family before that. Medical staff get the injury
 * follow-up list, no AI. Whether a report is visible is the server's answer, never decided here.
 */
export default function MatchSummaryScreen() {
  const { t, locale } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: string }>();
  const on = useFlag("ai.match.reports") === true;
  const q = useMatchReports(fixtureId, on);
  const generate = useGenerateMatchReports();
  const { toast } = useToast();
  const online = useIsOnline();
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.match.summary.title")}
        illustration="onboarding"
        testID="match.summary.off"
        title={t("mobile.match.unavailable.title")}
        description={t("mobile.match.unavailable")}
      />
    );
  const lang = locale.slice(0, 2);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.matchReport")}>
      {(r) => {
        const mine = r.canApprove
          ? r.reports
          : // A family may have the same report in several languages: theirs first, else any.
            [
              ...new Map(
                [...r.reports]
                  .sort((a, b) => Number(b.locale === lang) - Number(a.locale === lang))
                  .map((x) => [`${x.role}:${x.subjectAthleteId}`, x] as const)
                  .reverse(),
              ).values(),
            ];
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: t("mobile.match.summary.title") }} />
            <HeroPoster
              index={0}
              testID="match.summary.poster"
              eyebrow={mine[0]?.teamName ?? t("mobile.match.summary.title")}
              title={t("mobile.match.summary.poster")}
            />
            {r.canApprove ? <VideoReviewEntry fixtureId={fixtureId} /> : null}
            {r.canApprove ? (
              <Rise index={1}>
                <Card className="gap-3">
                  <Text className="font-body text-sm text-muted">
                    {t("mobile.match.summary.coachHint")}
                  </Text>
                  <AiAction
                    action={t("mobile.match.summary.draft")}
                    testID="match.summary.draft"
                    working={generate.isPending}
                    isDisabled={!online}
                    used={r.reports.length > 0 && r.remaining === 0}
                    onPress={() =>
                      generate.mutate(
                        { fixtureId, locale: lang, familyLocales: ["en", "ar", "ru"] },
                        {
                          onSuccess: () =>
                            void Haptics.notificationAsync(
                              Haptics.NotificationFeedbackType.Success,
                            ),
                          onError: (e) => toastFailure(toast, t("mobile.match.error"), e),
                        },
                      )
                    }
                  />
                  {!online ? (
                    <Text
                      testID="match.summary.draft.offline"
                      accessibilityLiveRegion="polite"
                      className="font-body text-xs text-muted"
                    >
                      {t("mobile.offline.needsConnection")}
                    </Text>
                  ) : null}
                  {generate.isPending ? <AiThinking label={t("mobile.ai.writing")} /> : null}
                  {r.remaining ? (
                    <Text className="font-body text-xs text-muted">
                      {t("mobile.match.summary.remaining", { count: r.remaining })}
                    </Text>
                  ) : null}
                </Card>
              </Rise>
            ) : null}

            {r.injuryFollowUp.length ? (
              <Section title={t("mobile.match.summary.followUp")} pictogram="athlete">
                <Card className="gap-2">
                  {r.injuryFollowUp.map((x) => (
                    <View key={`${x.athleteId}-${x.minute}`} className="flex-row gap-3">
                      <DataNum className="w-10 text-sm">{x.minute}′</DataNum>
                      <Text className="flex-1 font-body text-sm text-foreground">
                        {x.name ?? "—"}
                      </Text>
                    </View>
                  ))}
                </Card>
              </Section>
            ) : null}

            {mine.length === 0 && !r.injuryFollowUp.length ? (
              <Empty
                illustration="onboarding"
                testID="match.summary.empty"
                title={t("mobile.match.summary.emptyTitle")}
                description={t("mobile.match.summary.emptyBody")}
              />
            ) : null}

            {mine.map((x, i) => (
              <Rise key={x.id} index={i + 2}>
                <ReportCard report={x} canApprove={r.canApprove} />
              </Rise>
            ))}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function ReportCard({ report, canApprove }: { report: MatchReport; canApprove: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const approve = useApproveMatchReport();
  const discard = useDiscardMatchReport();
  const online = useIsOnline();
  const [body, setBody] = useState(report.body);
  const editable = canApprove && report.status === "draft";
  // The report is written in its own language: it reads in that direction, not the app's.
  const direction = { writingDirection: report.locale === "ar" ? "rtl" : "ltr" } as const;
  const done = (label: string) => ({
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label });
    },
    onError: (e: unknown) => {
      toastFailure(toast, t("mobile.match.error"), e);
    },
  });
  return (
    <StripeRow
      testID={`match.report.${report.id}`}
      title={t(`mobile.match.report.role.${report.role}` as never)}
      trailing={
        canApprove ? (
          <Pill
            label={t(`mobile.match.report.status.${report.status}` as never)}
            tone={report.status === "approved" ? "success" : "neutral"}
          />
        ) : null
      }
    >
      {editable ? (
        <FormField
          multiline
          hideLabel
          label={t("mobile.match.report.edit")}
          testID={`match.report.edit.${report.id}`}
          value={body}
          onChangeText={setBody}
          accessibilityLabel={t("mobile.match.report.edit")}
          inputProps={{ maxLength: 4000, style: direction }}
        />
      ) : (
        <Text className="font-body text-base text-foreground" style={direction}>
          {memberText(report.body)}
        </Text>
      )}
      <AiDraftLabel />
      {editable ? (
        <View className="flex-row gap-2">
          <Button
            className="min-h-11 flex-1"
            testID={`match.report.approve.${report.id}`}
            isDisabled={approve.isPending || !body.trim() || !online}
            accessibilityLabel={t("mobile.match.report.approve")}
            onPress={() =>
              approve.mutate(
                { id: report.id, body: body.trim() === report.body ? null : body.trim() },
                done(t("mobile.match.report.approved")),
              )
            }
          >
            {approve.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.match.report.approve")}
            </Button.Label>
          </Button>
          <Button
            variant="secondary"
            className="min-h-11"
            testID={`match.report.discard.${report.id}`}
            isDisabled={discard.isPending || !online}
            accessibilityLabel={t("mobile.match.report.discard")}
            onPress={() =>
              discard.mutate({ id: report.id }, done(t("mobile.match.report.discarded")))
            }
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.match.report.discard")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
      {editable && !online ? (
        <Text
          testID={`match.report.offline.${report.id}`}
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </StripeRow>
  );
}
