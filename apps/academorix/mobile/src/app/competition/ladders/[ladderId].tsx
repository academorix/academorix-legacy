import type { LadderChallengeView, LadderDetail, LadderPlayerView } from "@academorix/api";
import {
  useChallengeLadderPlayer,
  useLadder,
  useWithdrawLadderChallenge,
} from "@academorix/api/react";
import type { Id, LadderChallengeStatus } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Alert, Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { DataNum } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { longDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useToast } from "@/src/functions/toast.function";

/**
 * One ladder (row 2.34): the order (your rows marked), who you may challenge now inside the
 * ladder's window, your open challenges (withdraw), and the latest results. Results are entered
 * by staff; what the viewer may do is the server's answer (`canChallenge`, `canWithdraw`).
 */
const STATUS: Record<LadderChallengeStatus, { key: AcademorixMessageKey; tone: Tone }> = {
  open: { key: "mobile.ladders.status.open", tone: "accent" },
  played: { key: "mobile.ladders.status.played", tone: "success" },
  forfeited: { key: "mobile.ladders.status.forfeited", tone: "warning" },
  withdrawn: { key: "mobile.ladders.status.withdrawn", tone: "neutral" },
};

export default function LadderScreen() {
  const { t } = useI18n();
  const { ladderId } = useLocalSearchParams<{ ladderId: string }>();
  const q = useLadder(ladderId as Id<"ladder">);
  const online = useIsOnline();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.ladder")}>
      {(d) => {
        const open = d.challenges.filter((c) => c.status === "open");
        const decided = d.challenges.filter((c) => c.status !== "open").slice(0, 15);
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: d.ladder.name }} />
            <Text className="font-body text-sm text-muted">
              {t("mobile.ladders.rules", {
                range: d.ladder.rules.challengeRange,
                days: d.ladder.rules.responseDays,
              })}
            </Text>
            {!online &&
            (d.players.some((p) => p.mine && p.canChallenge.length) ||
              open.some((c) => c.canWithdraw)) ? (
              <Text
                testID="ladder.offline"
                accessibilityLiveRegion="polite"
                className="font-body text-xs text-muted"
              >
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
            <Section title={t("mobile.ladders.order")} pictogram="report">
              {d.players.length === 0 ? (
                <Empty
                  compact
                  pictogram="athlete"
                  testID="ladder.players.empty"
                  title={t("mobile.development.state.ladderPlayersEmptyTitle")}
                  description={t("mobile.development.state.ladderPlayersEmptyBody")}
                />
              ) : (
                <View className="overflow-hidden rounded-md border border-border bg-surface">
                  {d.players.map((p, i) => (
                    <PlayerRow key={p.id} d={d} p={p} first={i === 0} />
                  ))}
                </View>
              )}
            </Section>
            {open.length ? (
              <Section title={t("mobile.ladders.open")} pictogram="schedule">
                <View className="gap-3">
                  {open.map((c) => (
                    <OpenChallenge key={c.id} c={c} />
                  ))}
                </View>
              </Section>
            ) : null}
            {decided.length ? (
              <Section title={t("mobile.ladders.results")} pictogram="report">
                <View className="gap-2">
                  {decided.map((c) => (
                    <Card key={c.id} className="flex-row items-center gap-3">
                      <View className="flex-1 gap-0.5">
                        <Text className="font-body-semibold text-sm text-foreground">
                          {memberText(
                            t("mobile.ladders.versus", {
                              challenger: c.challengerName,
                              defender: c.defenderName,
                            }),
                          )}
                        </Text>
                        <Text className="font-body text-xs text-muted">
                          {c.decidedAt ? longDate(c.decidedAt) : ""}
                        </Text>
                      </View>
                      {c.scoreLabel ? <DataNum className="text-sm">{c.scoreLabel}</DataNum> : null}
                      <Pill label={t(STATUS[c.status].key)} tone={STATUS[c.status].tone} />
                    </Card>
                  ))}
                </View>
              </Section>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function PlayerRow({ d, p, first }: { d: LadderDetail; p: LadderPlayerView; first: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const challenge = useChallengeLadderPlayer();
  const online = useIsOnline();
  const nameOf = (id: string) => d.players.find((x) => x.id === id)?.athleteName ?? "";
  const send = (defenderId: Id<"ladderPlayer">) =>
    Alert.alert(
      t("mobile.ladders.challengeTitle", { name: nameOf(defenderId) }),
      t("mobile.ladders.challengeBody", { days: d.ladder.rules.responseDays }),
      [
        { text: t("mobile.ladders.cancel"), style: "cancel" },
        {
          text: t("mobile.ladders.challenge"),
          onPress: () =>
            challenge.mutate(
              { id: d.ladder.id, challengerId: p.id, defenderId },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({ variant: "success", label: t("mobile.ladders.challenged") });
                },
                onError: (e) => {
                  toastFailure(toast, t("mobile.ladders.failed"), e, {
                    fallback: t("mobile.ladders.tryAgain"),
                  });
                },
              },
            ),
        },
      ],
    );
  return (
    <View
      className={`gap-2 px-4 py-3 ${first ? "" : "border-t border-border"} ${p.mine ? "bg-accent-soft" : ""}`}
    >
      <View className="flex-row items-center gap-3">
        <DataNum className="w-8 text-base">{p.position}</DataNum>
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">
            {memberText(p.athleteName)}
          </Text>
          <Text className="font-body text-xs text-muted">
            {t("mobile.ladders.record", { won: p.won, played: p.played })}
          </Text>
        </View>
        {p.mine ? <Pill label={t("mobile.ladders.you")} tone="accent" icon={null} /> : null}
      </View>
      {p.mine && p.canChallenge.length ? (
        <View className="flex-row flex-wrap gap-2">
          {p.canChallenge.map((id) => (
            <Button
              key={id}
              size="sm"
              variant="secondary"
              className="min-h-11"
              isDisabled={challenge.isPending || !online}
              accessibilityLabel={t("mobile.ladders.challengeA11y", { name: nameOf(id) })}
              onPress={() => send(id)}
            >
              <Button.Label>
                {memberText(t("mobile.ladders.challengeWho", { name: nameOf(id) }))}
              </Button.Label>
            </Button>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function OpenChallenge({ c }: { c: LadderChallengeView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const withdraw = useWithdrawLadderChallenge();
  const online = useIsOnline();
  return (
    <Card className="gap-2">
      <Text className="font-body-semibold text-base text-foreground">
        {memberText(
          t("mobile.ladders.versus", { challenger: c.challengerName, defender: c.defenderName }),
        )}
      </Text>
      <Text className="font-body text-sm text-muted">
        {t("mobile.ladders.playBy", { date: longDate(c.playBy) })}
      </Text>
      {c.overdue ? <Pill label={t("mobile.ladders.overdue")} tone="warning" /> : null}
      {c.canWithdraw ? (
        <Button
          size="sm"
          variant="danger-soft"
          className="min-h-11"
          isDisabled={withdraw.isPending || !online}
          onPress={() =>
            Alert.alert(t("mobile.ladders.withdrawTitle"), t("mobile.ladders.withdrawBody"), [
              { text: t("mobile.ladders.keep"), style: "cancel" },
              {
                text: t("mobile.ladders.withdraw"),
                style: "destructive",
                onPress: () =>
                  withdraw.mutate(
                    { challengeId: c.id, version: c.version },
                    {
                      onSuccess: () => {
                        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        toast.show({ variant: "success", label: t("mobile.ladders.withdrawn") });
                      },
                      onError: (e) => {
                        toastFailure(toast, t("mobile.ladders.failed"), e, {
                          fallback: t("mobile.ladders.tryAgain"),
                        });
                      },
                    },
                  ),
              },
            ])
          }
        >
          <Button.Label>{t("mobile.ladders.withdraw")}</Button.Label>
        </Button>
      ) : null}
    </Card>
  );
}
