import type { AthleteGoals, GoalView } from "@academorix/api";
import { useAthleteGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { CloudOff, Plus, WifiOff } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

import { openGoalForm } from "./goal-form";
import { goalsSectionView } from "./goals-section-model";
import { GoalRow } from "./goal-row";

/** Where a goal opens: inside the athlete's Goals tab, or the shared root route. */
export type GoalHref = (id: GoalView["id"]) => void;

export const openSharedGoal: GoalHref = (id) =>
  router.push({ pathname: "/goals/[id]", params: { id } });

/** Active goals first (most urgent pace first), then proposals waiting for the coach. */
const PACE_ORDER = { overdue: 0, behind: 1, due_soon: 2, on_track: 3 } as const;
function ordered(current: readonly GoalView[]): GoalView[] {
  return [...current].sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    const p = PACE_ORDER[a.progress.pace] - PACE_ORDER[b.progress.pace];
    return p !== 0 ? p : a.dueDate.localeCompare(b.dueDate);
  });
}

/**
 * The athlete's goals: current (active + waiting for the coach) and, folded, the past ones.
 * Used by the athlete Goals tab and by the Goals section of the player profile (family and
 * coach). `emptyCta` shows the brand empty state with the propose / create action.
 */
export function GoalsList({
  data,
  onOpen,
  onNew,
  pastOpenByDefault = false,
  firstIndex = 0,
}: {
  data: AthleteGoals;
  onOpen: GoalHref;
  /** Null when the viewer can neither propose nor create. */
  onNew: (() => void) | null;
  pastOpenByDefault?: boolean;
  /** Where this list starts in the screen's arrival order (a poster above it takes the first). */
  firstIndex?: number;
}) {
  const { t } = useI18n();
  const [pastOpen, setPastOpen] = useState(pastOpenByDefault);
  const current = ordered(data.current);
  const newLabel = data.can.create ? t("mobile.goals.create") : t("mobile.goals.propose");

  if (!data.current.length && !data.past.length)
    return (
      <Empty
        illustration="team-pennant"
        title={t("mobile.goals.empty.title")}
        description={t(data.can.create ? "mobile.goals.empty.coach" : "mobile.goals.empty.body", {
          name: data.athleteName.split(" ")[0] ?? data.athleteName,
        })}
        actionLabel={onNew ? newLabel : undefined}
        onAction={onNew ?? undefined}
        actionTestID="goals.propose"
      />
    );

  return (
    <View className="gap-6">
      <Rise index={firstIndex}>
        <Section
          title={t("mobile.goals.section.current")}
          action={onNew ? newLabel : undefined}
          onAction={onNew ?? undefined}
          actionTestID="goals.propose"
        >
          <Text className="px-1 font-body text-xs text-muted">
            {t("mobile.goals.limit", { active: data.activeCount, limit: data.limit })}
          </Text>
          {current.length ? (
            <View className="gap-2.5">
              {current.map((g) => (
                <GoalRow key={g.id} goal={g} onPress={() => onOpen(g.id)} />
              ))}
            </View>
          ) : (
            <Empty
              compact
              pictogram="next"
              testID="goals.current.empty"
              title={t("mobile.goals.noCurrent")}
            />
          )}
        </Section>
      </Rise>

      {data.past.length ? (
        <Rise index={firstIndex + 1}>
          <Section
            title={t("mobile.goals.section.past")}
            action={
              pastOpen
                ? t("mobile.goals.hide")
                : t("mobile.goals.show", { count: data.past.length })
            }
            onAction={() => setPastOpen((o) => !o)}
          >
            {pastOpen ? (
              <View className="gap-2.5">
                {data.past.map((g) => (
                  <GoalRow key={g.id} goal={g} onPress={() => onOpen(g.id)} />
                ))}
              </View>
            ) : null}
          </Section>
        </Rise>
      ) : null}
    </View>
  );
}

/**
 * Goals on the player profile (family: a child; coach: a player). Proposing / creating opens
 * the stepped `/goals/new` formSheet; a goal opens `/goals/[id]`, where a guardian cheers and a coach decides.
 */
export function ProfileGoalsSection({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const online = useIsOnline();
  const moduleOn = useModuleOn("goals");
  // With the module off nothing is asked (the read would only be refused).
  const q = useAthleteGoals(moduleOn ? athleteId : null);
  const data = q.data;
  const view = goalsSectionView(moduleOn, q, online);
  // Off or refused: nothing (F41). A real failure says so (with Try again); loading is the skeleton.
  if (view === "hidden") return null;
  if (!data && view === "error") {
    const copy = ERROR_COPY[errorKind(q.error, online)];
    return (
      <Section title={t("mobile.goals.section.goals")}>
        <Notice
          testID="goals.failed"
          tone={online ? "danger" : "warning"}
          icon={online ? CloudOff : WifiOff}
          role="alert"
          title={t("mobile.queryState.title.goals")}
          {...(copy.action === "retry"
            ? {
                action: (
                  <Button
                    testID="goals.retry"
                    variant="secondary"
                    size="sm"
                    className="min-h-11 self-start"
                    accessibilityLabel={t("mobile.queryState.retry")}
                    onPress={() => void q.refetch()}
                  >
                    <Button.Label className="font-body-semibold">
                      {t("mobile.queryState.retry")}
                    </Button.Label>
                  </Button>
                ),
              }
            : {})}
        >
          {t(copy.descriptionKey)}
        </Notice>
      </Section>
    );
  }
  const onNew =
    data && (data.can.create || data.can.propose) ? () => openGoalForm(athleteId) : null;
  return !data ? (
    <Section title={t("mobile.goals.section.goals")}>
      <Skeleton testID="goals.loading" className="h-20 w-full rounded-md" />
    </Section>
  ) : !data.current.length && !data.past.length ? (
    <Section title={t("mobile.goals.section.goals")}>
      <View className="gap-3 rounded-md border border-border bg-surface p-4">
        <Empty
          compact
          testID="goals.empty"
          pictogram="athlete"
          title={t("mobile.goals.empty.title")}
          description={t(data.can.create ? "mobile.goals.empty.coach" : "mobile.goals.empty.body", {
            name: data.athleteName.split(" ")[0] ?? data.athleteName,
          })}
        />
        {onNew ? (
          <Button
            variant="secondary"
            size="sm"
            onPress={onNew}
            className="min-h-11 self-center"
            testID="goals.propose"
          >
            <Icon as={Plus} size={14} />
            <Button.Label className="font-body-semibold">
              {data.can.create ? t("mobile.goals.create") : t("mobile.goals.propose")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
    </Section>
  ) : (
    <GoalsList data={data} onOpen={openSharedGoal} onNew={onNew} />
  );
}
