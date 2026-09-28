import { useStudioBoards, useStudioLineups, useStudioPlans } from "@academorix/api/react";
import { formation, surface } from "@academorix/domain";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";

function Row({
  title,
  detail,
  badge,
  onPress,
}: {
  title: string;
  detail: string;
  badge?: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`${title}. ${detail}`}
      accessibilityRole="button"
      onPress={onPress}
    >
      <Card className="gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Heading className="flex-1 text-base" numberOfLines={1}>
            {title}
          </Heading>
          {badge}
        </View>
        <Text className="font-body text-sm text-muted">{detail}</Text>
      </Card>
    </Pressable>
  );
}

/** Coach Plans — Coach Studio on the phone: match-day lineups, session plans, tactics boards. */
export default function CoachPlans() {
  const boards = useStudioBoards();
  const plans = useStudioPlans();
  const lineups = useStudioLineups();
  const loading = boards.isLoading || plans.isLoading || lineups.isLoading;
  const empty = !loading && !boards.data?.length && !plans.data?.length && !lineups.data?.length;

  if (empty)
    return (
      <Empty
        illustration="empty-week"
        title="No session plans yet"
        description="Boards, session plans and lineups you build in Coach Studio show up here."
      />
    );

  return (
    <Screen onRefresh={() => Promise.all([boards.refetch(), plans.refetch(), lineups.refetch()])}>
      {loading ? <ListSkeleton rows={4} /> : null}
      {lineups.data?.length ? (
        <Section title="Lineups" pictogram="programme-team">
          {lineups.data.map((l) => (
            <Row
              key={l.id}
              badge={l.eventId ? <Pill label="Match set" tone="success" /> : null}
              detail={`${l.team.name} · ${formation(l.formationId)?.name ?? "No formation"} · ${l.starters} + ${l.bench} subs`}
              title={l.title}
              onPress={() => router.push({ pathname: "/studio/lineup/[id]", params: { id: l.id } })}
            />
          ))}
        </Section>
      ) : null}
      {plans.data?.length ? (
        <Section title="Session plans" pictogram="session">
          {plans.data.map((p) => (
            <Row
              key={p.id}
              badge={p.eventId ? <Pill label="Attached" tone="success" /> : null}
              detail={`${p.team?.name ?? "No team"} · ${p.blocks} blocks · ${p.minutes} min`}
              title={p.title}
              onPress={() => router.push({ pathname: "/studio/plan/[id]", params: { id: p.id } })}
            />
          ))}
        </Section>
      ) : null}
      {boards.data?.length ? (
        <Section title="Boards" pictogram="class">
          {boards.data.map((b) => (
            <Row
              key={b.id}
              badge={b.sharedWithAthletes ? <Pill label="Shared" tone="accent" /> : null}
              detail={`${b.team?.name ?? "Personal"} · ${b.surfaceId ? surface(b.surfaceId).label : b.mode === "sets" ? "Swim sets" : "Sequence"}${b.frames ? ` · ${b.frames} steps` : ""}`}
              title={b.title}
              onPress={() => router.push({ pathname: "/studio/board/[id]", params: { id: b.id } })}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
