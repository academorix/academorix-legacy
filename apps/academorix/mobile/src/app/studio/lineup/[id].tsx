import type { StudioLineupView, StudioPlayer } from "@academorix/api";
import { usePresenceRoom, useStudioLineup, useStudioSquad } from "@academorix/api/react";
import { formation, lineupBoard, sport, type Id, type SquadRef } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/src/components/studio/board-view";
import { ReadState } from "@/src/components/studio/read-state";
import { PlayerStatus, playerHasStatus } from "@/src/components/studio/player-status";
import { PresenceAvatars } from "@/src/components/presence/presence-avatars";
import { nameParts } from "@/src/components/competition/player-tile";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Heading } from "@/src/components/ui/typography";
import { formatDate } from "@/src/functions/format.function";
import { setPieceLabel } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/** Match-day lineup: the starting shape, bench, captain and set-piece takers, with availability. */
export default function LineupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useStudioLineup(id as Id<"lineup">);
  const { t } = useI18n();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.lineup")}>
      {(l) => <LineupBody lineup={l} />}
    </QueryState>
  );
}

function Row({
  p,
  role,
  captain,
  sportKey,
  testID,
}: {
  p: StudioPlayer | undefined;
  role: string;
  captain: boolean;
  sportKey: string;
  testID: string;
}) {
  const { t } = useI18n();
  if (!p)
    return (
      <StripeRow
        testID={testID}
        programme={programmeOf(sportKey)}
        title={t("mobile.studio.lineup.empty")}
        subtitle={role}
      />
    );
  const { firstName, lastName } = nameParts(p.name);
  return (
    <StripeRow
      testID={testID}
      programme={programmeOf(sportKey)}
      title={memberText(p.name)}
      subtitle={p.number !== null ? `#${p.number} · ${role}` : role}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={firstName}
          lastName={lastName}
          seed={p.athleteId}
          sportKey={sportKey}
        />
      }
      trailing={captain ? <Pill label={t("mobile.studio.lineup.captain")} tone="accent" /> : null}
    >
      {playerHasStatus(p) ? <PlayerStatus p={p} /> : null}
    </StripeRow>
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
  // Until the squad is read, every slot would say "Empty": wait for it, or say it did not load.
  const squadReady = squadQ.data !== undefined;

  return (
    <Screen onRefresh={() => squadQ.refetch()}>
      <Stack.Screen options={{ title: lineup.title }} />
      <HeroPoster
        index={0}
        testID="lineup.poster"
        programme={lineup.sportKey}
        eyebrow={
          lineup.session
            ? `${lineup.team.name} · ${formatDate(new Date(lineup.session.startsAt), {
                weekday: "short",
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}`
            : lineup.team.name
        }
        title={fm ? fm.name : lineup.title}
      />
      <PresenceAvatars view={presence} />
      {lineup.surfaceId ? (
        <Rise index={1}>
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
        </Rise>
      ) : null}
      {!squadReady ? (
        <ReadState
          query={squadQ}
          testID="lineup.squad"
          title={t("mobile.queryState.title.lineup")}
        />
      ) : null}
      {squadReady ? (
        <Rise index={2}>
          <Section title={t("mobile.studio.lineup.starting")} pictogram="programme-team">
            {lineup.slots.map((s) => (
              <Row
                key={s.slotId}
                testID={`lineup.slot.${s.slotId}`}
                sportKey={lineup.sportKey}
                captain={!!s.athleteId && s.athleteId === lineup.captainId}
                p={s.athleteId ? byId.get(s.athleteId) : undefined}
                role={s.role}
              />
            ))}
          </Section>
        </Rise>
      ) : null}
      {squadReady ? (
        <Rise index={3}>
          <Section
            title={t("mobile.studio.lineup.bench", { count: lineup.bench.length })}
            pictogram="athlete"
          >
            {lineup.bench.map((a, i) => (
              <Row
                key={a}
                testID={`lineup.bench.${a}`}
                sportKey={lineup.sportKey}
                captain={a === lineup.captainId}
                p={byId.get(a)}
                role={t("mobile.studio.lineup.subRole", { n: i + 1 })}
              />
            ))}
            {!lineup.bench.length ? (
              <Empty compact pictogram="athlete" title={t("mobile.studio.lineup.noSubs")} />
            ) : null}
          </Section>
        </Rise>
      ) : null}
      {squadReady && lineup.setPieces.length ? (
        <Rise index={4}>
          <Section title={t("mobile.studio.lineup.setPieces")} pictogram="next">
            <Card className="gap-2">
              {lineup.setPieces.map((p) => (
                <View key={p.kind} className="flex-row justify-between gap-3">
                  <Text className="font-body text-muted">{setPiece(p.kind)}</Text>
                  <Text className="flex-1 text-end font-body-semibold text-foreground">
                    {p.takerId ? memberText(byId.get(p.takerId)?.name ?? "—") : "—"}
                    {p.note ? ` · ${memberText(p.note)}` : ""}
                  </Text>
                </View>
              ))}
            </Card>
          </Section>
        </Rise>
      ) : null}
      {lineup.notes ? (
        <Rise index={5}>
          <Card>
            <Heading className="text-base">{t("mobile.studio.lineup.notes")}</Heading>
            <Text className="font-body text-foreground">{memberText(lineup.notes)}</Text>
          </Card>
        </Rise>
      ) : null}
    </Screen>
  );
}
