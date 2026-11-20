import { isApiError } from "@academorix/api";
import { useEffectiveSettings, useFlag, useMatchLive, useSaveSetting } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { Switch } from "heroui-native";
import { Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * The live scoreboard (plan ai-full-scope §16, "LiveScore" / "ParentMatch" artboards). The server
 * shapes it for the viewer: a family sees the score, the minute and only their own child (the other
 * side is never named, injuries never shown); staff see the log; medical staff see injury flags.
 * It refreshes from the live feed. A family member can turn on "Live match alerts" here (their own
 * choice; a goal push never names another child).
 */
export default function MatchLiveScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: string }>();
  const on = useFlag("match.live") === true;
  const pushOn = useFlag("match.goalPush") === true;
  const q = useMatchLive(fixtureId, on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.match.live.title") }} />
        <Text className="font-body text-sm text-muted">{t("mobile.match.unavailable")}</Text>
      </Screen>
    );
  return (
    <QueryState query={q}>
      {(m) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.match.live.title") }} />
          <Card className="items-center gap-2">
            <Text className="font-body-semibold text-base text-foreground">
              {m.opponent
                ? t("mobile.match.live.versus", { team: m.teamName, opponent: m.opponent })
                : m.teamName}
            </Text>
            <DataNum
              className="text-5xl"
              accessibilityLabel={t("mobile.match.scoreA11y", {
                ours: m.state.ours,
                theirs: m.state.theirs,
              })}
            >
              {m.state.ours} – {m.state.theirs}
            </DataNum>
            <View className="flex-row items-center gap-2">
              {m.state.phase === "live" ? (
                <DataNum className="text-base">{m.state.minute}′</DataNum>
              ) : null}
              <Pill
                label={t(`mobile.match.phase.${m.state.phase}` as never)}
                tone={m.state.phase === "live" ? "success" : "neutral"}
              />
            </View>
          </Card>

          {m.role === "family" && m.children.length ? (
            <Section title={t("mobile.match.live.yourChild")} pictogram="athlete">
              <Card className="gap-2">
                {m.children.map((c) => (
                  <View key={c.athleteId} className="flex-row items-center justify-between gap-2">
                    <Text className="flex-1 font-body text-sm text-foreground">{c.name}</Text>
                    <Text className="font-body text-sm text-muted">
                      {t("mobile.match.live.childLine", { minutes: c.minutes, goals: c.goals })}
                    </Text>
                    {c.onPitch ? (
                      <Pill label={t("mobile.match.live.onPitch")} tone="success" />
                    ) : null}
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          {m.goals.length ? (
            <Section title={t("mobile.match.live.goals")}>
              <Card className="gap-2">
                {m.goals.map((g, i) => (
                  <View key={`${g.minute}-${i}`} className="flex-row items-center gap-3">
                    <DataNum className="w-10 text-sm">{g.minute}′</DataNum>
                    <Text className="flex-1 font-body text-sm text-foreground">
                      {g.side === "ours"
                        ? g.name
                          ? t("mobile.match.event.goal", { name: g.name })
                          : t("mobile.match.live.weScored")
                        : t("mobile.match.event.conceded")}
                    </Text>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          {m.role !== "family" && m.injuries.length ? (
            <Section title={t("mobile.match.live.injuries")}>
              <Card className="gap-2">
                {m.injuries.map((x) => (
                  <View key={`${x.athleteId}-${x.minute}`} className="flex-row items-center gap-3">
                    <DataNum className="w-10 text-sm">{x.minute}′</DataNum>
                    <Text className="flex-1 font-body text-sm text-foreground">
                      {t("mobile.match.event.injury", { name: x.name ?? "—" })}
                    </Text>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          {m.role === "family" && pushOn ? <AlertsOptIn /> : null}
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
  const entry = settings.data?.entries.find((e) => e.key === "notifications.match.liveAlerts");
  if (!entry?.editable) return null;
  const value = entry.value === true;
  return (
    <Card className="flex-row items-center justify-between gap-3">
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("setting.notifications.match.liveAlerts")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("setting.notifications.match.liveAlerts.description")}
        </Text>
      </View>
      <Switch
        isSelected={value}
        accessibilityLabel={t("setting.notifications.match.liveAlerts")}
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
              onError: (e) =>
                toast.show({
                  variant: "danger",
                  label: isApiError(e) ? e.message : t("mobile.match.error"),
                }),
            },
          )
        }
      />
    </Card>
  );
}
