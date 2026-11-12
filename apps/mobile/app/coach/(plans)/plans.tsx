import { useStudioBoards, useStudioLineups, useStudioPlans } from "@academorix/api/react";
import { formation, surface } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { SearchX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { PlanDetailPane } from "@/components/studio/plan-detail";
import { DetailPlaceholder, MasterDetail, useIsWide } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryPending, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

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
  const { t } = useI18n();
  const boards = useStudioBoards();
  const plans = useStudioPlans();
  const lineups = useStudioLineups();
  // Waiting until all three have data, so a failed fetch shows its error, not the empty state.
  const loading = [boards, plans, lineups].some((q) => q.data === undefined);
  const empty = !loading && !boards.data?.length && !plans.data?.length && !lineups.data?.length;
  // Tablets (width ≥ 600): the list beside a preview of the selected session plan. Lineups and
  // boards still open full screen — the board needs the whole canvas.
  const wide = useIsWide();
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId | null>(null);
  const shownPlanId = selectedPlanId ?? plans.data?.[0]?.id ?? null;
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = <T extends { title: string }>(rows: readonly T[] | undefined): T[] =>
    (rows ?? []).filter((r) => !needle || r.title.toLowerCase().includes(needle));
  const shownLineups = matches(lineups.data);
  const shownPlans = matches(plans.data);
  const shownBoards = matches(boards.data);
  const noMatch =
    !loading && !!needle && !shownLineups.length && !shownPlans.length && !shownBoards.length;

  if (empty)
    return (
      <Empty
        illustration="empty-week"
        title={t("mobile.coach.plans.emptyTitle")}
        description={t("mobile.coach.plans.emptyBody")}
      />
    );

  const master = (
    <Screen onRefresh={() => Promise.all([boards.refetch(), plans.refetch(), lineups.refetch()])}>
      {loading ? <QueryPending query={[boards, plans, lineups]} rows={4} /> : null}
      {noMatch ? <Empty compact icon={SearchX} title={t("mobile.coach.plans.noMatch")} /> : null}
      {shownLineups.length ? (
        <Section title={t("mobile.coach.plans.lineups")} pictogram="programme-team">
          {shownLineups.map((l) => (
            <Row
              key={l.id}
              badge={
                l.eventId ? <Pill label={t("mobile.coach.plans.matchSet")} tone="success" /> : null
              }
              detail={t("mobile.coach.plans.lineupDetail", {
                team: l.team.name,
                formation: formation(l.formationId)?.name ?? t("mobile.coach.plans.noFormation"),
                starters: l.starters,
                bench: l.bench,
              })}
              title={l.title}
              onPress={() => router.push({ pathname: "/studio/lineup/[id]", params: { id: l.id } })}
            />
          ))}
        </Section>
      ) : null}
      {shownPlans.length ? (
        <Section title={t("mobile.coach.plans.sessionPlans")} pictogram="session">
          {shownPlans.map((p) => (
            <Row
              key={p.id}
              badge={
                p.eventId ? <Pill label={t("mobile.coach.plans.attached")} tone="success" /> : null
              }
              detail={t("mobile.coach.plans.planDetail", {
                team: p.team?.name ?? t("mobile.coach.plans.noTeam"),
                blocks: p.blocks,
                minutes: p.minutes,
              })}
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
      {shownBoards.length ? (
        <Section title={t("mobile.coach.plans.boards")} pictogram="class">
          {shownBoards.map((b) => (
            <Row
              key={b.id}
              badge={
                b.sharedWithAthletes ? (
                  <Pill label={t("mobile.coach.plans.shared")} tone="accent" />
                ) : null
              }
              detail={t(
                b.frames ? "mobile.coach.plans.boardDetailSteps" : "mobile.coach.plans.boardDetail",
                {
                  team: b.team?.name ?? t("mobile.coach.plans.personal"),
                  kind: b.surfaceId
                    ? surface(b.surfaceId).label
                    : b.mode === "sets"
                      ? t("mobile.coach.plans.swimSets")
                      : t("mobile.coach.plans.sequence"),
                  frames: b.frames,
                },
              )}
              title={b.title}
              onPress={() => router.push({ pathname: "/studio/board/[id]", params: { id: b.id } })}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );

  return (
    <>
      {/* Native header search under the large title, as on the roster (row 4.24). */}
      <Stack.SearchBar
        placeholder={t("mobile.coach.plans.search")}
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <MasterDetail
        master={master}
        detail={
          shownPlanId ? (
            <PlanDetailPane key={shownPlanId} id={shownPlanId} />
          ) : (
            <DetailPlaceholder>
              <Empty
                illustration="empty-week"
                title={t("mobile.coach.plans.noneSelectedTitle")}
                description={t("mobile.coach.plans.noneSelectedBody")}
              />
            </DetailPlaceholder>
          )
        }
      />
    </>
  );
}
