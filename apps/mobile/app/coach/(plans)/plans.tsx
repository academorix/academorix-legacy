import { useStudioBoards, useStudioLineups, useStudioPlans } from "@academorix/api/react";
import { formation, surface } from "@academorix/domain";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { PlanDetailPane } from "@/components/studio/plan-detail";
import { DetailPlaceholder, MasterDetail, useIsWide } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";

type PlanId = NonNullable<ReturnType<typeof useStudioPlans>["data"]>[number]["id"];

function Row({
  title,
  detail,
  badge,
  onPress,
  selected = false,
}: {
  title: string;
  detail: string;
  badge?: ReactNode;
  onPress: () => void;
  /** Highlights the row shown in the tablet detail pane. */
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={`${title}. ${detail}`}
      accessibilityRole="button"
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={onPress}
      // Selection ring (tablet detail pane only); phones never pass `selected`.
      className={selected ? "-m-1 rounded-lg border-2 border-link p-0.5" : undefined}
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
  // Tablets (width ≥ 600): the list beside a preview of the selected session plan. Lineups and
  // boards still open full screen — the board needs the whole canvas.
  const wide = useIsWide();
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId | null>(null);
  const shownPlanId = selectedPlanId ?? plans.data?.[0]?.id ?? null;

  if (empty)
    return (
      <Empty
        illustration="empty-week"
        title="No session plans yet"
        description="Boards, session plans and lineups you build in Coach Studio show up here."
      />
    );

  const master = (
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
              selected={wide && p.id === shownPlanId}
              onPress={() =>
                wide
                  ? setSelectedPlanId(p.id)
                  : router.push({ pathname: "/studio/plan/[id]", params: { id: p.id } })
              }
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

  return (
    <MasterDetail
      master={master}
      detail={
        shownPlanId ? (
          <PlanDetailPane key={shownPlanId} id={shownPlanId} />
        ) : (
          <DetailPlaceholder>
            <Empty
              illustration="empty-week"
              title="No session plan selected"
              description="Session plans you build in Coach Studio preview here."
            />
          </DetailPlaceholder>
        )
      }
    />
  );
}
