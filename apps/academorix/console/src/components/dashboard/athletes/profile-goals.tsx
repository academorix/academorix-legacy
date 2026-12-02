import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteDetail, GoalView } from "@academorix/api";
import { useAthleteGoals } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { GoalCreateFlow } from "../development/goal-create-flow";
import { GoalDetailDrawer, GoalRow } from "../development/goals-kit";
import { DrawerSection, useStackedOverlay } from "../drawer";
import { TabHeader } from "./profile-kit";
import { Notice } from "@/components/platform";

/*
 * Athlete drawer → Goals: current (active + proposed) and past goals with progress, pace and
 * due date; a new goal (CreateFlow stacked over the drawer); approve / decline proposals,
 * confirm milestones, extend, drop; and the goal detail (timeline, check-ins, cheers) nested
 * over the drawer. What the viewer may do is the server's `can`.
 */
export function GoalsTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const q = useAthleteGoals(d.athlete.id);
  const stack = useStackedOverlay();
  const [session, setSession] = useState(0);
  const [openId, setOpenId] = useState<GoalView["id"] | null>(null);
  const g = q.data;
  const open = (goal: GoalView) => setOpenId(goal.id);

  return (
    <div className="space-y-6">
      <TabHeader
        action={
          g?.can.create ? (
            <Button
              variant="primary"
              onPress={() => {
                setSession((s) => s + 1);
                stack.setIsOpen("goal-create", true);
              }}
            >
              <Plus aria-hidden className="size-4" />
              {t("console.goals.new")}
            </Button>
          ) : null
        }
        title={t("console.goals.tab")}
      >
        {g
          ? t("console.goals.activeOfLimit", { active: g.activeCount, limit: g.limit })
          : t("console.goals.tabHint")}
      </TabHeader>

      <PageState
        error={q.error}
        isPending={!g}
        label={t("console.goals.loading")}
        onRetry={() => void q.refetch()}
      >
        {g ? (
          <>
            {g.activeCount >= g.limit && g.current.some((x) => x.status === "proposed") ? (
              <Notice kind="warning">{t("console.goals.limitReached", { limit: g.limit })}</Notice>
            ) : null}
            <DrawerSection title={t("console.goals.current", { count: g.current.length })}>
              {g.current.length === 0 ? (
                <EmptyState
                  title={t("console.goals.emptyCurrent")}
                  why={g.can.create ? t("console.goals.emptyCurrentHint") : null}
                />
              ) : (
                <ul className="divide-y divide-separator rounded-surface border border-separator">
                  {g.current.map((goal) => (
                    <GoalRow key={goal.id} goal={goal} onOpen={open} />
                  ))}
                </ul>
              )}
            </DrawerSection>
            <DrawerSection title={t("console.goals.past", { count: g.past.length })}>
              {g.past.length === 0 ? (
                <p className="type-small text-muted">{t("console.goals.emptyPast")}</p>
              ) : (
                <ul className="divide-y divide-separator rounded-surface border border-separator">
                  {g.past.map((goal) => (
                    <GoalRow key={goal.id} goal={goal} onOpen={open} />
                  ))}
                </ul>
              )}
            </DrawerSection>
          </>
        ) : null}
      </PageState>

      {g?.can.create ? (
        <GoalCreateFlow
          athleteId={d.athlete.id}
          athleteName={fullName(d.athlete)}
          session={session}
        />
      ) : null}
      <GoalDetailDrawer goalId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
