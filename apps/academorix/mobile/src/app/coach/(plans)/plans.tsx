import { useStudioBoards, useStudioLineups, useStudioPlans } from "@academorix/api/react";
import { formation, surface } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { ChevronRight, SearchX } from "lucide-react-native";
import { useRef, useState, type ReactNode } from "react";
import type { SearchBarCommands } from "react-native-screens";
import { View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { PlanDetailPane } from "@/src/components/studio/plan-detail";
import { DetailPlaceholder, MasterDetail, useIsWide } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

type PlanId = NonNullable<ReturnType<typeof useStudioPlans>["data"]>[number]["id"];

function Row({
  testID,
  sportKey,
  picto,
  title,
  detail,
  badge,
  onPress,
  selected = false,
}: {
  testID: string;
  sportKey: string;
  picto: PictoName;
  title: string;
  detail: string;
  badge?: ReactNode;
  onPress: () => void;
  /** Highlights the row shown in the tablet detail pane. */
  selected?: boolean;
}) {
  const tone = programmeTone(sportKey);
  return (
    <StripeRow
      testID={testID}
      programme={programmeOf(sportKey)}
      title={memberText(title)}
      subtitle={detail}
      subtitleLines={2}
      selected={selected}
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className={`size-11 items-center justify-center rounded-md ${tone.soft}`}
        >
          <Pictogram name={picto} size={24} />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          {badge}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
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
  // The native search field keeps its own text: "Clear search" goes through it.
  const searchRef = useRef<SearchBarCommands>(null);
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
      <ToneGlow testID="plans.glow" />
      {/* Everything here is made in Coach Studio: the lockup names it once, at the head. */}
      <Rise index={0}>
        <ProductLockup product="studio" align="start" testID="plans.lockup" />
      </Rise>
      {loading ? (
        <QueryPending
          query={[boards, plans, lineups]}
          rows={4}
          title={t("mobile.queryState.title.plans")}
        />
      ) : null}
      {noMatch ? (
        <Empty
          compact
          icon={SearchX}
          testID="plans.noMatch"
          actionTestID="plans.noMatch.clear"
          title={t("mobile.coach.plans.noMatch")}
          description={t("mobile.coach.state.plansNoMatchBody")}
          actionLabel={t("mobile.coach.state.clearSearch")}
          onAction={() => {
            searchRef.current?.clearText();
            setQuery("");
          }}
        />
      ) : null}
      {shownLineups.length ? (
        <Rise index={1}>
          <Section title={t("mobile.coach.plans.lineups")} pictogram="programme-team">
            {shownLineups.map((l) => (
              <Row
                key={l.id}
                testID={`plans.lineup.${l.id}`}
                sportKey={l.sportKey}
                picto="programme-team"
                badge={
                  l.eventId ? (
                    <Pill label={t("mobile.coach.plans.matchSet")} tone="success" />
                  ) : null
                }
                detail={t("mobile.coach.plans.lineupDetail", {
                  team: l.team.name,
                  formation: formation(l.formationId)?.name ?? t("mobile.coach.plans.noFormation"),
                  starters: l.starters,
                  bench: l.bench,
                })}
                title={l.title}
                onPress={() =>
                  router.push({ pathname: "/studio/lineup/[id]", params: { id: l.id } })
                }
              />
            ))}
          </Section>
        </Rise>
      ) : null}
      {shownPlans.length ? (
        <Rise index={2}>
          <Section title={t("mobile.coach.plans.sessionPlans")} pictogram="session">
            {shownPlans.map((p) => (
              <Row
                key={p.id}
                testID={`plans.plan.${p.id}`}
                sportKey={p.sportKey}
                picto="session"
                badge={
                  p.eventId ? (
                    <Pill label={t("mobile.coach.plans.attached")} tone="success" />
                  ) : null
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
        </Rise>
      ) : null}
      {shownBoards.length ? (
        <Rise index={3}>
          <Section title={t("mobile.coach.plans.boards")} pictogram="class">
            {shownBoards.map((b) => (
              <Row
                key={b.id}
                testID={`plans.board.${b.id}`}
                sportKey={b.sportKey}
                picto="class"
                badge={
                  b.sharedWithAthletes ? (
                    <Pill label={t("mobile.coach.plans.shared")} tone="accent" />
                  ) : null
                }
                detail={t(
                  b.frames
                    ? "mobile.coach.plans.boardDetailSteps"
                    : "mobile.coach.plans.boardDetail",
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
                onPress={() =>
                  router.push({ pathname: "/studio/board/[id]", params: { id: b.id } })
                }
              />
            ))}
          </Section>
        </Rise>
      ) : null}
    </Screen>
  );

  return (
    <>
      {/* Native header search under the large title, as on the roster (row 4.24). */}
      <Stack.SearchBar
        ref={searchRef}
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
