import type { SeasonReelState } from "@academorix/api";
import {
  useFlag,
  useRemakeSeasonReel,
  useSeasonReel,
  useWithdrawSeasonReel,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { pendingReviewLine } from "@academorix/i18n";
import { router, Stack, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { Button } from "heroui-native";
import { Alert, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { SeasonReelMaking } from "@/src/components/app-error-screen/season-reel/making";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FallbackText } from "@/src/components/ui/fallback-text";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { DataNum, Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { longDate, time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * The season in review reel for one child (L-C1, ACA-1452; board mobile-canvas
 * `MobileFamilySeasonReel`, frames 1, 3, 4, 11 to 14). Behind `video.seasonReel`: off, or a child
 * this member is not the guardian of, the server answers not_found and the screen says the reel is
 * not available here. The server decides everything shown: whether the season is long enough,
 * whether a guardian agreed (who and when), whether this member may decide or share, and which
 * highlights are still consented. The reel uses the child's drawn character, never a photo.
 */
export default function SeasonReelScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const on = useFlag("video.seasonReel") === true;
  const q = useSeasonReel(athleteId ?? null, on);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.seasonReel.title")}
        illustration="welcome-progress"
        testID="seasonReel.off"
        title={t("mobile.seasonReel.off.title")}
        description={t("mobile.seasonReel.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.seasonReel.title")}>
      {(s) => <SeasonReelBody s={s} refresh={q.refetch} />}
    </QueryState>
  );
}

function SeasonReelBody({ s, refresh }: { s: SeasonReelState; refresh: () => Promise<unknown> }) {
  const { t } = useI18n();
  const remake = useRemakeSeasonReel();
  const { toast } = useToast();
  const online = useIsOnline();
  const name = s.firstName;

  if (!s.season)
    return (
      <MessageScreen
        headerTitle={t("mobile.seasonReel.title")}
        illustration="empty-schedule"
        testID="seasonReel.noSeason"
        title={t("mobile.seasonReel.noSeason.title")}
        description={t("mobile.seasonReel.noSeason.body")}
        onRefresh={refresh}
      />
    );

  if (remake.isPending || s.reel?.status === "making")
    return <SeasonReelMaking name={name} seasonName={s.season.name} />;

  if (s.consent.agreed && s.reel?.status === "failed")
    return (
      <MessageScreen
        headerTitle={t("mobile.seasonReel.title")}
        illustration="sample-data"
        testID="seasonReel.failed"
        title={t("mobile.seasonReel.failed.title")}
        description={withPendingNode(
          <FallbackText
            k="mobile.seasonReel.failed.body"
            text={t("mobile.seasonReel.failed.body")}
          />,
          pendingReviewLine(t, ["mobile.seasonReel.failed.body"]),
        )}
        action={
          s.canDecide && online
            ? {
                label: t("mobile.seasonReel.failed.retry"),
                testID: "seasonReel.failed.retry",
                onPress: () =>
                  remake.mutate(
                    { athleteId: s.athleteId },
                    {
                      onSuccess: () =>
                        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
                      onError: (e) => toastFailure(toast, t("mobile.seasonReel.failed.title"), e),
                    },
                  ),
              }
            : undefined
        }
        secondaryAction={{ label: t("mobile.seasonReel.close"), onPress: () => router.back() }}
      />
    );

  if (!s.eligible)
    return (
      <MessageScreen
        headerTitle={t("mobile.seasonReel.title")}
        illustration="welcome-progress"
        testID="seasonReel.tooShort"
        title={t("mobile.seasonReel.tooShort.title", { name })}
        description={t("mobile.seasonReel.tooShort.body", {
          minimum: s.sessions.minimum,
          name,
          attended: s.sessions.attended,
        })}
        onRefresh={refresh}
      >
        <Card className="gap-1">
          <Text className="font-body text-sm text-muted">
            {t("mobile.seasonReel.tooShort.progress")}
          </Text>
          <DataNum className="text-xl">
            {t("mobile.seasonReel.ofCount", {
              count: s.sessions.attended,
              total: s.sessions.minimum,
            })}
          </DataNum>
        </Card>
      </MessageScreen>
    );

  const ready = s.consent.agreed && s.reel?.status === "ready" && s.reel.content;
  const content = s.reel?.content ?? null;

  return (
    <Screen onRefresh={refresh}>
      <Stack.Screen options={{ title: t("mobile.seasonReel.title") }} />
      <Rise index={0}>
        <Card className="gap-4">
          <View className="flex-row items-center gap-3">
            <Face kind="athlete" size="base" firstName={name} lastName="" seed={s.athleteId} />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{name}</Text>
              <Text className="font-body text-sm text-muted">{s.season.name}</Text>
            </View>
            <Pill
              label={
                ready ? t("mobile.seasonReel.status.ready") : t("mobile.seasonReel.status.notMade")
              }
              tone={ready ? "success" : "neutral"}
            />
          </View>
          <View className="gap-1">
            <Eyebrow>{t("mobile.seasonReel.eyebrow")}</Eyebrow>
            <Title>{t("mobile.seasonReel.headline", { name })}</Title>
            <Text className="font-body text-sm text-muted">
              {ready ? t("mobile.seasonReel.readyLine") : t("mobile.seasonReel.intro")}
            </Text>
          </View>
          <StatLine
            label={t("mobile.seasonReel.sessionsLabel")}
            value={
              content
                ? t("mobile.seasonReel.attendedOf", {
                    count: content.sessions.attended,
                    total: content.sessions.total,
                  })
                : t("mobile.seasonReel.attendedSoFar", { count: s.sessions.attended })
            }
          />
          {content ? (
            <StatLine
              label={t("mobile.seasonReel.awardsLabel")}
              value={t("mobile.seasonReel.awardsLine", {
                medals: content.awards.medals,
                badges: content.awards.badges,
              })}
            />
          ) : null}
          {ready ? (
            <Button
              testID="seasonReel.watch"
              onPress={() =>
                router.push({
                  pathname: "/season-reel/[athleteId]/watch",
                  params: { athleteId: s.athleteId },
                })
              }
              accessibilityLabel={t("mobile.seasonReel.watch")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.seasonReel.watch")}
              </Button.Label>
            </Button>
          ) : s.canDecide ? (
            <Button
              testID="seasonReel.make"
              isDisabled={!online}
              onPress={() =>
                router.push({
                  pathname: "/season-reel/[athleteId]/consent",
                  params: { athleteId: s.athleteId },
                })
              }
              accessibilityLabel={t("mobile.seasonReel.make", { name })}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.seasonReel.make", { name })}
              </Button.Label>
            </Button>
          ) : (
            <Text className="font-body text-sm text-muted">
              {t("mobile.seasonReel.askGuardian")}
            </Text>
          )}
          {s.consent.askAgain ? (
            <Notice tone="info" compact testID="seasonReel.askAgain">
              {t("mobile.seasonReel.askAgain")}
            </Notice>
          ) : null}
          {!online ? (
            <Text accessibilityLiveRegion="polite" className="font-body text-xs text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
        </Card>
      </Rise>
      {s.consent.agreed ? (
        <Rise index={1}>
          <ManageConsent s={s} />
        </Rise>
      ) : null}
    </Screen>
  );
}

function StatLine({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3 border-t border-border pt-3">
      <Text className="font-body text-sm text-muted">{label}</Text>
      <DataNum className="text-sm text-foreground">{value}</DataNum>
    </View>
  );
}

/** Frame 11 and 12: who agreed and when, what goes in, and withdrawing (it deletes the reel). */
function ManageConsent({ s }: { s: SeasonReelState }) {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const online = useIsOnline();
  const withdraw = useWithdrawSeasonReel();
  const name = s.firstName;
  const when = s.consent.agreedAt;
  // ACA-2987: the agreement's words show the approved English until their translation is signed off.
  const pending = pendingReviewLine(t, [
    "mobile.seasonReel.consent.given",
    "mobile.seasonReel.withdraw.body",
  ]);
  const ask = () =>
    Alert.alert(
      t("mobile.seasonReel.withdraw.title"),
      withPending(t("mobile.seasonReel.withdraw.body", { name }), pending),
      [
        { text: t("mobile.seasonReel.withdraw.keep"), style: "cancel" },
        {
          text: t("mobile.seasonReel.withdraw.confirm"),
          style: "destructive",
          onPress: () =>
            withdraw.mutate(
              { athleteId: s.athleteId },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toastSuccess(toast, t("mobile.seasonReel.withdraw.done"));
                },
                onError: (e) => toastFailure(toast, t("mobile.seasonReel.withdraw.title"), e),
              },
            ),
        },
      ],
    );
  return (
    <Section
      title={t("mobile.seasonReel.consent.manageTitle", { name })}
      titleKey="mobile.seasonReel.consent.manageTitle"
      pictogram="athlete"
    >
      <Card className="gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="font-body-semibold text-base text-foreground">
            {tn("mobile.seasonReel.consent.given")}
          </Text>
          <Pill
            label={t("mobile.seasonReel.consent.on")}
            labelKey="mobile.seasonReel.consent.on"
            tone="success"
          />
        </View>
        {when ? (
          <Text className="font-body text-sm text-muted">
            {s.consent.agreedByYou
              ? tn("mobile.seasonReel.consent.byYou", { date: longDate(when), time: time(when) })
              : tn("mobile.seasonReel.consent.byName", {
                  name: s.consent.agreedByName ?? "",
                  date: longDate(when),
                  time: time(when),
                })}
          </Text>
        ) : null}
        <Text className="font-body text-sm text-muted">
          {tn("mobile.seasonReel.consent.drawn", { name })}
        </Text>
        {pending ? (
          <Text testID="seasonReel.consent.pending" className="font-body text-xs text-muted">
            {pending}
          </Text>
        ) : null}
        {s.canDecide ? (
          <Button
            testID="seasonReel.withdraw"
            variant="ghost"
            className="self-start"
            isDisabled={withdraw.isPending || !online}
            onPress={ask}
            accessibilityLabel={t("mobile.seasonReel.withdraw.button")}
          >
            {withdraw.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold text-danger">
              {tn("mobile.seasonReel.withdraw.button")}
            </Button.Label>
          </Button>
        ) : null}
      </Card>
    </Section>
  );
}

/**
 * `withPending` for a message drawn as a node (marked in the approved English, ACA-3020): the
 * pending-review line stays plain text in the reader's language.
 */
function withPendingNode(text: ReactNode, pending: string | null): ReactNode {
  return pending ? (
    <>
      {text}
      {`\n\n${pending}`}
    </>
  ) : (
    text
  );
}

/** A message with the "translation pending review" line under it, when there is one (ACA-2987). */
function withPending(text: string, pending: string | null): string {
  return pending ? `${text}\n\n${pending}` : text;
}
