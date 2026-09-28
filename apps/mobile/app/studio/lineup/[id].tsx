import type { StudioLineupView, StudioPlayer } from "@academorix/api";
import { useStudioLineup, useStudioSquad } from "@academorix/api/react";
import { formation, lineupBoard, sport, type Id, type SquadRef } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/components/studio/board-view";
import { PlayerStatus } from "@/components/studio/player-status";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";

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
  return (
    <View className="flex-row items-start gap-3 py-2">
      <Text className="w-12 font-body-semibold text-muted">{role}</Text>
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-foreground">
          {p ? `${p.number !== null ? `#${p.number} ` : ""}${p.name}` : "Empty"}
          {captain ? " (C)" : ""}
        </Text>
        {p ? <PlayerStatus p={p} /> : null}
      </View>
    </View>
  );
}

function LineupBody({ lineup }: { lineup: StudioLineupView }) {
  const { width } = useWindowDimensions();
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
  const content = useMemo(() => lineupBoard(lineup, names), [lineup, names]);
  const setPieceLabel = (k: string) =>
    sport(lineup.sportKey).studio.setPieces.find((x) => x.key === k)?.label ?? k;
  const fm = formation(lineup.formationId);

  return (
    <Screen onRefresh={() => squadQ.refetch()}>
      <Stack.Screen options={{ title: lineup.title }} />
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill label={lineup.team.name} />
        {fm ? <Pill label={fm.name} tone="accent" /> : null}
        {lineup.session ? (
          <Pill
            icon={null}
            label={new Date(lineup.session.startsAt).toLocaleString(undefined, {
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
          accessibilityLabel={`Starting lineup in ${fm?.name ?? "no formation"}`}
          content={content}
          squad={byId}
          width={width - 32}
        />
      ) : null}
      <Section title="Starting" pictogram="programme-team">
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
      <Section title={`Bench (${lineup.bench.length})`} pictogram="athlete">
        <Card className="py-2">
          {lineup.bench.map((a, i) => (
            <Row key={a} captain={a === lineup.captainId} p={byId.get(a)} role={`S${i + 1}`} />
          ))}
          {!lineup.bench.length ? (
            <Text className="py-2 font-body text-muted">No substitutes named.</Text>
          ) : null}
        </Card>
      </Section>
      {lineup.setPieces.length ? (
        <Section title="Set pieces" pictogram="next">
          <Card className="gap-2">
            {lineup.setPieces.map((p) => (
              <View key={p.kind} className="flex-row justify-between gap-3">
                <Text className="font-body text-muted">{setPieceLabel(p.kind)}</Text>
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
          <Heading className="text-base">Notes</Heading>
          <Text className="font-body text-foreground">{lineup.notes}</Text>
        </Card>
      ) : null}
    </Screen>
  );
}
