import type { StudioTeam } from "@academorix/api";
import {
  useStudioSquad,
  useStudioTeams,
  useTagMapEvent,
  useTeamEventMap,
  useVoidMapEvent,
} from "@academorix/api/react";
import { sport, type EventResult, type Id, type Point } from "@academorix/domain";
import { useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { EventMapView } from "@/src/components/studio/event-map-view";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import {
  emptyHistory,
  periodOf,
  pushTag,
  sessionClock,
  stepTag,
  TAG_PERIODS,
  type TagPeriod,
} from "@/src/functions/event-tagging.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Two-tap tagging on the coach's phone (ACA-315, row 12.24): tap where it happened on the map,
 * then the result. Undo / redo void and restore on the server (nothing is deleted). Kinds,
 * targets and the surface come from `sport(key).studio.eventMap`; whether this coach may tag
 * is the server's `canEdit`. Performance data of a minor: coaches and console staff only.
 */
export default function EventMapScreen() {
  const { eventId, teamId, startsAt, endsAt } = useLocalSearchParams<{
    eventId: string;
    teamId: string;
    startsAt: string;
    endsAt: string;
  }>();
  const { t } = useI18n();
  const teams = useStudioTeams();
  return (
    <QueryState query={teams} title={t("mobile.queryState.title.eventMap")}>
      {(list) => {
        const team = list.find((x) => x.id === teamId);
        // Not one of this coach's Studio teams (or no map for its sport): the server said no.
        return team && sport(team.sportKey).studio.eventMap ? (
          <Tagging
            team={team}
            session={{ id: eventId as Id<"event">, startsAt: startsAt ?? "", endsAt: endsAt ?? "" }}
          />
        ) : (
          <Screen>
            <Text className="px-1 font-body text-sm text-muted">
              {t("console.studio.eventMap.readOnly")}
            </Text>
          </Screen>
        );
      }}
    </QueryState>
  );
}

function Tagging({
  team,
  session,
}: {
  team: StudioTeam;
  session: { id: Id<"event">; startsAt: string; endsAt: string };
}) {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const online = useIsOnline();
  const config = sport(team.sportKey).studio.eventMap;
  const map = useTeamEventMap(team.id, session.id);
  const squad = useStudioSquad(team.id, session.id);
  const tag = useTagMapEvent();
  const voidTag = useVoidMapEvent();
  const [pending, setPending] = useState<Point | null>(null);
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(null);
  const [kind, setKind] = useState(config?.kinds[0]?.key ?? "");
  const [target, setTarget] = useState<string | null>(null);
  const [period, setPeriod] = useState<TagPeriod>("");
  const [history, setHistory] = useState(emptyHistory);

  const players = squad.data?.players ?? [];
  const athlete = athleteId ?? players[0]?.athleteId ?? null;
  const events = useMemo(
    () =>
      (map.data?.find((v) => v.sportKey === team.sportKey)?.events ?? []).filter((e) => !e.voided),
    [map.data, team.sportKey],
  );
  if (!config) return null;
  const kindDef = config.kinds.find((k) => k.key === kind) ?? config.kinds[0]!;
  const canTag = team.canEdit && !!athlete;
  const busy = tag.isPending || voidTag.isPending;

  const record = (result: EventResult, at: number) => {
    if (!pending || !athlete) return;
    tag.mutate(
      {
        teamId: team.id,
        athleteId: athlete,
        sessionId: session.id,
        kind: kindDef.key,
        from: pending,
        target,
        result,
        t: sessionClock(session.startsAt, session.endsAt, at),
        period: periodOf(period),
      },
      {
        onSuccess: (v) => {
          setHistory((h) => pushTag(h, v.id));
          setPending(null);
          toastSuccess(toast, t("console.studio.eventMap.tagged"));
        },
        onError: (e) => toastFailure(toast, t("console.studio.eventMap.tagFailed"), e),
      },
    );
  };

  const step = (dir: "undo" | "redo") => {
    const move = stepTag(history, dir);
    if (!move) return;
    voidTag.mutate(
      { id: move.id as Id<"mapEvent">, voided: dir === "undo" },
      {
        onSuccess: () => setHistory(move.next),
        onError: (e) =>
          toastFailure(
            toast,
            t(
              dir === "undo"
                ? "console.studio.eventMap.undoFailed"
                : "console.studio.eventMap.redoFailed",
            ),
            e,
          ),
      },
    );
  };

  return (
    <Screen
      contentClassName="gap-5"
      onRefresh={() => Promise.all([map.refetch(), squad.refetch()])}
    >
      <Text className="px-1 font-body text-sm text-muted">
        {tn("console.studio.eventMap.privacy")}
      </Text>
      <QueryState query={map} title={t("mobile.queryState.title.eventMap")}>
        {() => (
          <EventMapView
            config={config}
            events={events}
            pending={canTag ? pending : null}
            label={t("console.studio.eventMap.mapLabel", {
              team: team.name,
              count: String(events.length),
            })}
            hint={canTag ? t("console.studio.eventMap.tagHint") : undefined}
            pickZoneLabel={t("console.studio.eventMap.pickZone")}
            zoneActionLabel={(zone) => t("console.studio.eventMap.zoneAction", { zone })}
            onTap={canTag ? setPending : undefined}
          />
        )}
      </QueryState>
      <Text className="px-1 font-body text-xs text-muted">
        {t("console.studio.eventMap.legend", {
          success: kindDef.results.success,
          fail: kindDef.results.fail,
        })}
      </Text>

      <QueryState query={squad} title={t("mobile.queryState.title.eventMap")}>
        {() =>
          !team.canEdit ? (
            <Text className="px-1 font-body text-sm text-muted">
              {t("console.studio.eventMap.readOnly")}
            </Text>
          ) : !players.length ? (
            <Empty compact pictogram="athlete" title={t("console.studio.eventMap.noAthletes")} />
          ) : (
            <View className="gap-4">
              <View
                accessibilityLiveRegion="polite"
                className="flex-row flex-wrap items-center gap-2"
              >
                {pending ? (
                  <>
                    <Text className="font-body-semibold text-sm text-foreground">
                      {t("console.studio.eventMap.pending")}
                    </Text>
                    <Button
                      size="sm"
                      className="min-h-11"
                      isDisabled={busy || !online}
                      onPress={() => record("success", Date.now())}
                    >
                      <Button.Label>{kindDef.results.success}</Button.Label>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="min-h-11"
                      isDisabled={busy || !online}
                      onPress={() => record("fail", Date.now())}
                    >
                      <Button.Label>{kindDef.results.fail}</Button.Label>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="min-h-11"
                      onPress={() => setPending(null)}
                    >
                      <Button.Label>{t("console.studio.eventMap.cancel")}</Button.Label>
                    </Button>
                  </>
                ) : (
                  <Text className="flex-1 font-body text-sm text-muted">
                    {t("console.studio.eventMap.tagHint")}
                  </Text>
                )}
              </View>
              <View className="flex-row gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  isDisabled={busy || !online || !history.done.length}
                  onPress={() => step("undo")}
                >
                  <Button.Label>{t("console.studio.eventMap.undo")}</Button.Label>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  isDisabled={busy || !online || !history.undone.length}
                  onPress={() => step("redo")}
                >
                  <Button.Label>{t("console.studio.eventMap.redo")}</Button.Label>
                </Button>
              </View>

              {!online ? (
                <Text testID="studio.eventMap.offline" className="font-body text-sm text-muted">
                  {t("mobile.offline.needsConnection")}
                </Text>
              ) : null}

              <Choice
                title={t("console.studio.eventMap.athlete")}
                options={players.map((p) => ({
                  id: p.athleteId as string,
                  label: memberText(p.label),
                }))}
                value={athlete ?? ""}
                onChange={(id) => setAthleteId(id as Id<"athlete">)}
              />
              <Choice
                title={t("console.studio.eventMap.kind")}
                options={config.kinds.map((k) => ({ id: k.key, label: k.label }))}
                value={kindDef.key}
                onChange={setKind}
              />
              {config.targets.length ? (
                <Choice
                  title={t("console.studio.eventMap.target")}
                  options={[
                    { id: "", label: t("console.studio.eventMap.noTarget") },
                    ...config.targets.map((x) => ({ id: x.key, label: x.label })),
                  ]}
                  value={target ?? ""}
                  onChange={(id) => setTarget(id || null)}
                />
              ) : null}
              <Choice
                title={t("console.studio.eventMap.period")}
                options={TAG_PERIODS.map((p) => ({
                  id: p,
                  label: p
                    ? t("console.studio.eventMap.periodN", { n: p })
                    : t("console.studio.eventMap.noPeriod"),
                }))}
                value={period}
                onChange={(id) => setPeriod(id as TagPeriod)}
              />
            </View>
          )
        }
      </QueryState>
    </Screen>
  );
}

/** One-of choice as a row of chips; the selected one is filled and announced as selected. */
function Choice({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <View className="gap-2">
      <Eyebrow className="px-1">{title}</Eyebrow>
      <View className="flex-row flex-wrap gap-2 px-1">
        {options.map((o) => (
          <Button
            key={o.id}
            size="sm"
            className="min-h-11"
            variant={o.id === value ? "primary" : "secondary"}
            accessibilityState={{ selected: o.id === value }}
            onPress={() => onChange(o.id)}
          >
            <Button.Label>{o.label}</Button.Label>
          </Button>
        ))}
      </View>
    </View>
  );
}
