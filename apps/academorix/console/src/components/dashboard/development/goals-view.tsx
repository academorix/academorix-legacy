import { EmptyState } from "@/components/platform/empty-state";
import type { GoalView } from "@academorix/api";
import { useAdminTeams, useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { PageShell } from "../layout";
import { TeamCombobox } from "../pickers";
import { PageState } from "@/components/platform/page-states";
import { Panel } from "../ui";
import { GoalDetailDrawer, GoalRow } from "./goals-kit";

/*
 * Development → Goals (/development/goals, ?team=<id>): the team overview for coaches and
 * staff — counts by status (a HeroUI Pro KPI group), proposals to review (approve / decline
 * inline), then goals behind pace, due soon and recently achieved. Every list comes from the
 * server's `TeamGoalsOverview` (null team = every team the viewer covers). A goal opens its
 * detail drawer here; the athlete link opens their profile on the Goals tab.
 */

export function GoalsView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const teamId = (params.get("team") ?? null) as Id<"team"> | null;
  const teams = useAdminTeams();
  const q = useTeamGoals({ teamId });
  const [openId, setOpenId] = useState<GoalView["id"] | null>(null);
  // A strip tile narrows the page to its list; "Active" (or a second press) shows them all.
  const [focus, setFocus] = useState<string>(ALL);
  const toggle = filterToggle(focus, setFocus);
  const shows = (id: string) => focus === ALL || focus === id;
  const teamOptions = useMemo(
    () =>
      (teams.data ?? []).map((r) => ({
        id: r.team.id,
        name: r.team.name,
        sportKey: r.team.sportKey,
        ageGroup: r.team.ageGroup,
      })),
    [teams.data],
  );
  const o = q.data;
  const open = (g: GoalView) => setOpenId(g.id);

  const kpis: readonly {
    id: string;
    label: string;
    value: number | undefined;
    tone?: "warning";
  }[] = [
    { id: "active", label: t("console.goals.status.active"), value: o?.counts.active },
    { id: "proposed", label: t("console.goals.status.proposed"), value: o?.counts.proposed },
    {
      id: "behind",
      label: t("console.goals.pace.behind"),
      value: o?.behind,
      tone: o?.behind ? "warning" : undefined,
    },
    { id: "dueSoon", label: t("console.goals.pace.due_soon"), value: o?.dueSoon },
    { id: "achieved", label: t("console.goals.status.achieved"), value: o?.counts.achieved },
  ];

  return (
    <PageShell
      description={t("console.goals.team.description")}
      title={t("console.goals.team.title")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <TeamCombobox
            className="w-full sm:w-72"
            label={t("console.goals.team.filter")}
            teams={teamOptions}
            placeholder={t("console.goals.team.all")}
            value={teamId}
            onChange={(id) => setParams(id ? { team: id } : {}, { replace: true })}
          />
        </div>

        {!o && !q.isError ? (
          <KpiStripSkeleton count={kpis.length + 1} label={t("console.goals.team.counts")} />
        ) : o ? (
          <KpiStrip label={t("console.goals.team.counts")}>
            {kpis.map((k) => (
              <MetricKpi
                key={k.id}
                label={k.label}
                tone={k.tone}
                value={k.value}
                {...(k.id === "active"
                  ? { isActive: focus === ALL, onPress: () => setFocus(ALL) }
                  : toggle(k.id))}
              />
            ))}
            <MetricKpi
              comparison={t("console.analytics.vsPrev30d")}
              goodWhen="down"
              label={t("console.goals.team.missed30d")}
              previous={o.settled.missed.previous}
              value={o.settled.missed.value}
            />
          </KpiStrip>
        ) : null}

        <PageState
          error={q.error}
          isPending={!o}
          label={t("console.goals.loading")}
          rows={6}
          onRetry={() => void q.refetch()}
        >
          {o ? (
            <div className="space-y-5">
              {shows("proposed") ? (
                <GoalList
                  description={t("console.goals.team.proposalsHint")}
                  empty={t("console.goals.team.proposalsEmpty")}
                  why={t("console.goals.team.proposalsWhy")}
                  goals={o.proposals}
                  title={t("console.goals.team.proposals", { count: o.proposals.length })}
                  onOpen={open}
                />
              ) : null}
              <div className="grid gap-5 xl:grid-cols-2">
                {shows("behind") ? (
                  <GoalList
                    empty={t("console.goals.team.behindEmpty")}
                    why={t("console.goals.team.behindWhy")}
                    goals={o.behindGoals}
                    title={t("console.goals.team.behind", { count: o.behindGoals.length })}
                    onOpen={open}
                  />
                ) : null}
                {shows("dueSoon") ? (
                  <GoalList
                    empty={t("console.goals.team.dueSoonEmpty")}
                    why={t("console.goals.team.dueSoonWhy")}
                    goals={o.dueSoonGoals}
                    title={t("console.goals.team.dueSoon", { count: o.dueSoonGoals.length })}
                    onOpen={open}
                  />
                ) : null}
              </div>
              {shows("achieved") ? (
                <GoalList
                  empty={t("console.goals.team.achievedEmpty")}
                  why={t("console.goals.team.achievedWhy")}
                  goals={o.recentlyAchieved}
                  title={t("console.goals.team.achieved", { count: o.recentlyAchieved.length })}
                  onOpen={open}
                />
              ) : null}
            </div>
          ) : null}
        </PageState>
      </div>
      <GoalDetailDrawer goalId={openId} onClose={() => setOpenId(null)} />
    </PageShell>
  );
}

function GoalList({
  title,
  description,
  empty,
  why,
  goals,
  onOpen,
}: {
  title: string;
  description?: ReactNode;
  empty: string;
  why: string;
  goals: readonly GoalView[];
  onOpen: (g: GoalView) => void;
}) {
  const t = useT();
  return (
    <Panel bodyClassName="px-0 pb-0" description={description} title={title}>
      {goals.length === 0 ? (
        <EmptyState title={empty} why={why} />
      ) : (
        <ul className="divide-y divide-separator border-t border-separator">
          {goals.map((g) => (
            <GoalRow
              key={g.id}
              showAthlete
              footer={
                <Link
                  className="type-small inline-flex items-center gap-1 text-muted hover:text-foreground"
                  to={`/people/athletes/${g.athleteId}?tab=goals`}
                >
                  {t("console.goals.team.openAthlete", { name: g.athleteName })}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              }
              goal={g}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}
