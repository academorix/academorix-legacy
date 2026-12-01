import { useEffectiveSettings, useFlag, useMatchLive, useSaveSetting } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { MatchScoreboard } from "@/src/components/competition/scoreboard";
import { ScoreboardShare } from "@/src/components/competition/scoreboard-share";
import { nameParts } from "@/src/components/competition/player-tile";
import { staleSince } from "@/src/components/development/state-model";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * The live scoreboard (plan ai-full-scope §16, "LiveScore" / "ParentMatch" artboards). The server
 * shapes it for the viewer: a family sees the score, the minute and only their own child (the other
 * side is never named, injuries never shown); staff see the log; medical staff see injury flags.
 * It refreshes from the live feed. A family member can turn on "Live match alerts" here (their own
 * choice; a goal push never names another child). Staff of the team may also share a public live
 * score link (`ScoreboardShare`, behind `match.scoreboardLink`; counts and team names only).
 */
export default function MatchLiveScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: string }>();
  const on = useFlag("match.live") === true;
  const pushOn = useFlag("match.goalPush") === true;
  const q = useMatchLive(fixtureId, on);
  const online = useIsOnline();
  // A failed or paused refresh keeps the last score on screen: say how old it is.
  const staleAt = staleSince({
    data: q.data,
    isRefetchError: q.isRefetchError,
    fetchStatus: q.fetchStatus,
    dataUpdatedAt: q.dataUpdatedAt,
    online,
  });
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.match.live.title")}
        illustration="onboarding"
        testID="match.live.off"
        title={t("mobile.match.unavailable.title")}
        description={t("mobile.match.unavailable")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.matchLive")}>
      {(m) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.match.live.title") }} />
          <ToneGlow testID="match.live.glow" />
          {staleAt !== null ? (
            <Notice
              tone="warning"
              compact
              testID="match.live.stale"
              role="status"
              liveRegion="polite"
            >
              {t("mobile.safety.state.updatedRetrying", {
                time: time(new Date(staleAt).toISOString()),
              })}
            </Notice>
          ) : null}
          <MatchScoreboard
            index={0}
            testID="match.live.scoreboard"
            eyebrow={memberText(
              m.opponent
                ? t("mobile.match.live.versus", { team: m.teamName, opponent: m.opponent })
                : m.teamName,
            )}
            ours={m.state.ours}
            theirs={m.state.theirs}
            clock={m.state.phase === "live" ? `${m.state.minute}′` : null}
            clockA11y={t("mobile.match.minuteA11y", { minute: m.state.minute })}
            phaseLabel={t(`mobile.match.phase.${m.state.phase}` as never)}
            live={m.state.phase === "live"}
            scoreA11y={t("mobile.match.scoreA11y", {
              ours: m.state.ours,
              theirs: m.state.theirs,
            })}
          />

          {m.role === "family" && m.children.length ? (
            <Rise index={1}>
              <Section title={t("mobile.match.live.yourChild")} pictogram="athlete">
                {m.children.map((c) => {
                  const { firstName, lastName } = nameParts(c.name ?? "");
                  return (
                    <StripeRow
                      key={c.athleteId}
                      testID={`match.live.child.${c.athleteId}`}
                      title={memberText(c.name ?? "—")}
                      subtitle={t("mobile.match.live.childLine", {
                        minutes: c.minutes,
                        goals: c.goals,
                      })}
                      leading={
                        <Face
                          kind="athlete"
                          size="base"
                          firstName={firstName}
                          lastName={lastName}
                          seed={c.athleteId}
                        />
                      }
                      trailing={
                        c.onPitch ? (
                          <Pill label={t("mobile.match.live.onPitch")} tone="success" />
                        ) : null
                      }
                    />
                  );
                })}
              </Section>
            </Rise>
          ) : null}

          {m.goals.length ? (
            <Rise index={2}>
              <Section title={t("mobile.match.live.goals")} pictogram="programme-team">
                <Card className="gap-2">
                  {m.goals.map((g, i) => (
                    <View key={`${g.minute}-${i}`} className="flex-row items-center gap-3">
                      <DataNum className="w-10 text-sm">{g.minute}′</DataNum>
                      <Text className="flex-1 font-body text-sm text-foreground">
                        {memberText(
                          g.side === "ours"
                            ? g.name
                              ? t("mobile.match.event.goal", { name: g.name })
                              : t("mobile.match.live.weScored")
                            : t("mobile.match.event.conceded"),
                        )}
                      </Text>
                    </View>
                  ))}
                </Card>
              </Section>
            </Rise>
          ) : null}

          {m.role !== "family" && m.injuries.length ? (
            <Rise index={3}>
              <Section title={t("mobile.match.live.injuries")} pictogram="athlete">
                <Card className="gap-2">
                  {m.injuries.map((x) => (
                    <View
                      key={`${x.athleteId}-${x.minute}`}
                      className="flex-row items-center gap-3"
                    >
                      <DataNum className="w-10 text-sm">{x.minute}′</DataNum>
                      <Text className="flex-1 font-body text-sm text-foreground">
                        {memberText(t("mobile.match.event.injury", { name: x.name ?? "—" }))}
                      </Text>
                    </View>
                  ))}
                </Card>
              </Section>
            </Rise>
          ) : null}

          {m.role === "family" && pushOn ? (
            <Rise index={4}>
              <AlertsOptIn />
            </Rise>
          ) : null}

          {m.role === "staff" ? (
            <Rise index={5}>
              <ScoreboardShare fixtureId={fixtureId} />
            </Rise>
          ) : null}
        </Screen>
      )}
    </QueryState>
  );
}

/** "Live match alerts": the member's own opt-in (off until turned on). */
function AlertsOptIn() {
  const { t } = useI18n();
  const { toast } = useToast();
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  const online = useIsOnline();
  const entry = settings.data?.entries.find((e) => e.key === "notifications.match.liveAlerts");
  if (!entry?.editable) return null;
  const value = entry.value === true;
  return (
    <Card className="gap-2">
      <SwitchRow
        variant="plain"
        switchTestID="match.live.alerts"
        title={t("setting.notifications.match.liveAlerts")}
        description={t("setting.notifications.match.liveAlerts.description")}
        selected={value}
        disabled={!online}
        accessibilityLabel={t("setting.notifications.match.liveAlerts")}
        titleClassName="font-body-semibold text-base text-foreground"
        descriptionClassName="font-body text-sm text-muted"
        onSelectedChange={(next) =>
          save.mutate(
            {
              scope: "user",
              key: "notifications.match.liveAlerts",
              value: next,
              expectedVersion: entry.rowVersion,
            },
            {
              onSuccess: () => void Haptics.selectionAsync(),
              onError: (e) => toastFailure(toast, t("mobile.match.error"), e),
            },
          )
        }
      />
      {!online ? (
        <Text
          testID="match.live.alerts.offline"
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Card>
  );
}
