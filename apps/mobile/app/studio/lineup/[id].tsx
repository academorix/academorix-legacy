import type { StudioLineupView, StudioPlayer } from "@academorix/api";
import { usePresenceRoom, useStudioLineup, useStudioSquad } from "@academorix/api/react";
import { formation, lineupBoard, sport, type Id, type SquadRef } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/components/studio/board-view";
import { PlayerStatus } from "@/components/studio/player-status";
import { PresenceAvatars } from "@/components/presence/presence-avatars";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";
import { formatDate } from "@/lib/format";
import { setPieceLabel } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

/** Match-day lineup: the starting shape, bench, captain and set-piece takers, with availability. */
export default function LineupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useStudioLineup(id as Id<"lineup">);
  return <QueryState query={q}>{(l) => <LineupBody lineup={l} />}</QueryState>;
}

function Row({
  p,
  role,
  captain,
}: {
  p: StudioPlayer | undefined;
  role: string;
  captain: boolean;
}) {
  const { t } = useI18n();
  return (
    <View className="flex-row items-start gap-3 py-2">
      <Text className="w-12 font-body-semibold text-muted">{role}</Text>
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-foreground">
          {p
            ? `${p.number !== null ? `#${p.number} ` : ""}${p.name}`
            : t("mobile.studio.lineup.empty")}
          {captain ? ` ${t("mobile.studio.lineup.captainMark")}` : ""}
        </Text>
        {p ? <PlayerStatus p={p} /> : null}
      </View>
    </View>
  );
}

function LineupBody({ lineup }: { lineup: StudioLineupView }) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  // Spec 047: presence for Studio documents (board, lineup, plan).
  const presence = usePresenceRoom(`lineup:${lineup.id}` as const);
  const squadQ = useStudioSquad(lineup.teamId, lineup.eventId);
  const byId = useMemo(
    () => new Map((squadQ.data?.players ?? []).map((p) => [p.athleteId as string, p])),
    [squadQ.data],
  );
  const names = useMemo(
    () =>
      new Map<string, SquadRef>(
        [...byId.values()].map((p) => [
          p.athleteId,
          { athleteId: p.athleteId, label: p.label, number: p.number },
        ]),
      ),
    [byId],
  );
  // An academy formation draws at the version the lineup pinned (row 2.67).
  const pinned = useMemo(() => (lineup.formation ? [lineup.formation] : []), [lineup.formation]);
  const content = useMemo(() => lineupBoard(lineup, names, pinned), [lineup, names, pinned]);
  const setPiece = (k: string) =>
    setPieceLabel(
      t,
      k,
      sport(lineup.sportKey).studio.setPieces.find((x) => x.key === k)?.label ?? k,
    );
  const fm = formation(lineup.formationId, pinned);

  return (
    <Screen onRefresh={() => squadQ.refetch()}>
      <Stack.Screen options={{ title: lineup.title }} />
      <PresenceAvatars view={presence} />
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill label={lineup.team.name} />
        {fm ? <Pill label={fm.name} tone="accent" /> : null}
        {lineup.session ? (
          <Pill
            icon={null}
            label={formatDate(new Date(lineup.session.startsAt), {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          />
        ) : null}
      </View>
      {lineup.surfaceId ? (
        <BoardView
          accessibilityLabel={
            fm
              ? t("mobile.studio.lineup.boardLabel", { formation: fm.name })
              : t("mobile.studio.lineup.boardLabelNoFormation")
          }
          content={content}
          squad={byId}
          width={width - 32}
        />
      ) : null}
      <Section title={t("mobile.studio.lineup.starting")} pictogram="programme-team">
        <Card className="py-2">
          {lineup.slots.map((s) => (
            <Row
              key={s.slotId}
              captain={!!s.athleteId && s.athleteId === lineup.captainId}
              p={s.athleteId ? byId.get(s.athleteId) : undefined}
              role={s.role}
            />
          ))}
        </Card>
      </Section>
      <Section
        title={t("mobile.studio.lineup.bench", { count: lineup.bench.length })}
        pictogram="athlete"
      >
        <Card className="py-2">
          {lineup.bench.map((a, i) => (
            <Row
              key={a}
              captain={a === lineup.captainId}
              p={byId.get(a)}
              role={t("mobile.studio.lineup.subRole", { n: i + 1 })}
            />
          ))}
          {!lineup.bench.length ? (
            <Text className="py-2 font-body text-muted">{t("mobile.studio.lineup.noSubs")}</Text>
          ) : null}
        </Card>
      </Section>
      {lineup.setPieces.length ? (
        <Section title={t("mobile.studio.lineup.setPieces")} pictogram="next">
          <Card className="gap-2">
            {lineup.setPieces.map((p) => (
              <View key={p.kind} className="flex-row justify-between gap-3">
                <Text className="font-body text-muted">{setPiece(p.kind)}</Text>
                <Text className="flex-1 text-right font-body-semibold text-foreground">
                  {p.takerId ? (byId.get(p.takerId)?.name ?? "—") : "—"}
                  {p.note ? ` · ${p.note}` : ""}
                </Text>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}
      {lineup.notes ? (
        <Card>
          <Heading className="text-base">{t("mobile.studio.lineup.notes")}</Heading>
          <Text className="font-body text-foreground">{lineup.notes}</Text>
        </Card>
      ) : null}
    </Screen>
  );
}
