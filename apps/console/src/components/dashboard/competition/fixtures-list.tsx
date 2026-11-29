import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { FixtureView } from "@academorix/api";
import { useAdminTeams, useCompetitions, useFixtures } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { TriangleExclamation } from "@gravity-ui/icons";
import { StatusChip } from "@/components/platform/status";
import { Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { FocusModeButton, FocusModeShell, fixtureDayFocus } from "@/components/platform/focus-mode";
import { KpiStrip, MetricKpi } from "../analytics";
import { ALL, FilterSelect } from "../filters";
import { PageShell, ViewSegment } from "../layout";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { useT } from "@/components/i18n/i18n";
import { useAllOfLevel } from "@academorix/tenancy";
import { useNow } from "@/hooks/use-now";
import { academyToday } from "../datetime";
import { OutcomeChip, Side, whenLabel } from "./fixtures-kit";
import { countPlayedIn, countResultDue, countUpcoming, isResultDue } from "./fixtures-model";

// --- fixtures page -------------------------------------------------------------------------------

export function FixturesView() {
  const t = useT();
  const now = useNow();
  const allOf = useAllOfLevel();
  const [competition, setCompetition] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [when, setWhen] = useState<"upcoming" | "results">("upcoming");
  const list = useCompetitions();
  const teams = useAdminTeams();
  const scope = {
    competitionId: competition === ALL ? undefined : (competition as Id<"competition">),
    teamId: team === ALL ? undefined : (team as Id<"team">),
    oursOnly: false,
  };
  // Both sets load so the figures above the list never depend on the segment; the table shows
  // the one the segment picks.
  const upcoming = useFixtures({ when: "upcoming", ...scope });
  const results = useFixtures({ when: "results", ...scope });
  const q = when === "upcoming" ? upcoming : results;
  const navigate = useNavigate();
  const [focus, setFocus] = useState(false);

  const rows = q.data ?? [];
  const resource = useResource({
    noun: "fixture",
    plural: "fixtures",
    module: "M11",
    list: q,
  });

  // Loading → skeleton; failed → "—".
  const figure = (
    qq: typeof q,
    count: (rows: readonly FixtureView[]) => number,
  ): number | null | undefined => (qq.data ? count(qq.data) : qq.isPending ? undefined : null);
  const resultDue = figure(upcoming, (r) => countResultDue(r, now));
  const thisMonth = academyToday(new Date(now)).slice(0, 7);
  const monthOf = (iso: string) => academyToday(new Date(iso)).slice(0, 7);

  const columns: readonly ResourceColumn<(typeof rows)[number]>[] = [
    {
      id: "fixture",
      header: t("console.rest.competition.fixture"),
      isPrimary: true,
      minWidth: 180,
      value: (f) => (f.away ? `${f.home.name} v ${f.away.name}` : f.roundLabel),
      cell: (f) =>
        f.away ? (
          <>
            <Side name={f.home.name} ours={f.home.ours} />{" "}
            <span className="text-muted">{t("console.rest.competition.v")}</span>{" "}
            <Side name={f.away.name} ours={f.away.ours} />
          </>
        ) : (
          <span className="font-semibold">{f.roundLabel}</span>
        ),
    },
    {
      id: "competition",
      header: t("console.rest.competition.col.competition"),
      minWidth: 160,
      value: (f) => f.competitionName,
      cell: (f) => (
        <span>
          {f.competitionName}
          <span className="type-small block text-muted">{f.roundLabel}</span>
        </span>
      ),
    },
    {
      id: "when",
      header: t("console.rest.competition.col.when"),
      minWidth: 140,
      value: (f) => f.startsAt,
      cell: (f) => whenLabel(f.startsAt),
    },
    {
      id: "venue",
      header: t("console.rest.competition.col.venue"),
      minWidth: 120,
      value: (f) => f.venue,
      cell: (f) => <span className="type-small">{f.venue}</span>,
    },
    {
      id: "result",
      header: t("console.rest.competition.col.result"),
      minWidth: 140,
      value: (f) => f.scoreLabel ?? "",
      cell: (f) => (
        <span className="flex items-center gap-2">
          {f.scoreLabel ? (
            <span className="font-semibold tabular-nums">{f.scoreLabel}</span>
          ) : f.status === "completed" ? (
            <span className="text-muted">{t("console.rest.competition.recorded")}</span>
          ) : null}
          <OutcomeChip f={f} />
          {isResultDue(f, now) ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("console.rest.competition.resultDue")}
              tone="warning"
            />
          ) : null}
        </span>
      ),
    },
  ];

  const filters = (
    <>
      <FilterSelect
        allLabel={t("console.rest.competition.allCompetitions")}
        label={t("console.rest.competition.col.competition")}
        options={(list.data ?? []).map((c) => ({ id: c.id, label: c.name }))}
        value={competition}
        onChange={setCompetition}
      />
      <FilterSelect
        allLabel={allOf("team", t("console.rest.competition.allTeams"))}
        label={t("console.rest.competition.col.team")}
        options={(teams.data ?? []).map((r) => ({ id: r.team.id, label: r.team.name }))}
        value={team}
        onChange={setTeam}
      />
    </>
  );

  return (
    <PageShell
      actions={<FocusModeButton onPress={() => setFocus(true)} />}
      description={t("console.rest.competition.fixturesDescription")}
      filterCount={(competition !== ALL ? 1 : 0) + (team !== ALL ? 1 : 0)}
      filters={filters}
      title={t("console.rest.competition.fixtures")}
      variant="list"
    >
      <div className="space-y-4">
        <KpiStrip label={t("console.rest.competition.fixtureFigures")}>
          <MetricKpi
            label={t("console.rest.competition.upcoming")}
            value={figure(upcoming, (r) => countUpcoming(r, now))}
          />
          <MetricKpi
            label={t("console.rest.competition.resultDue")}
            tone={resultDue ? "warning" : undefined}
            value={resultDue}
          />
          <MetricKpi
            label={t("console.rest.competition.playedThisMonth")}
            value={figure(results, (r) => countPlayedIn(r, thisMonth, monthOf))}
          />
        </KpiStrip>
        <ViewSegment
          ariaLabel={t("console.rest.competition.showWhen")}
          options={[
            { id: "upcoming", label: t("console.rest.competition.upcoming") },
            { id: "results", label: t("console.rest.competition.results") },
          ]}
          value={when}
          onChange={setWhen}
        />
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.rest.competition.loadingFixtures")}
          onRetry={() => void q.refetch()}
          rows={8}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState
                title={
                  when === "upcoming"
                    ? t("console.rest.competition.noUpcoming")
                    : t("console.rest.competition.noResults")
                }
              />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.rest.competition.fixtures")}
              columns={columns}
              csvFilename="fixtures"
              empty={{
                title:
                  when === "upcoming"
                    ? t("console.rest.competition.noUpcoming")
                    : t("console.rest.competition.noResults"),
              }}
              getRowId={(f) => f.id}
              onView={(f) => void navigate(f.id)}
              resource={resource}
              searchPlaceholder={t("console.rest.competition.search")}
            />
          )}
        </PageState>
      </div>
      {focus ? <FixtureDayFocus onClose={() => setFocus(false)} /> : null}
    </PageShell>
  );
}

/**
 * Competition → fixture day in Focus Mode: today's fixtures across every competition — played,
 * results due, how ours went — one bar per competition. Mounted only while open, so the two
 * extra queries (today spans "upcoming" and "results") run only on the wall screen.
 */
function FixtureDayFocus({ onClose }: { onClose: () => void }) {
  const openedAt = useNow();
  const t = useT();
  const upcoming = useFixtures({ when: "upcoming", oursOnly: false });
  const results = useFixtures({ when: "results", oursOnly: false });
  const f = useMemo(() => {
    const all = [...(results.data ?? []), ...(upcoming.data ?? [])];
    const byId = new Map(all.map((x) => [x.id, x]));
    const now = new Date(openedAt);
    return fixtureDayFocus([...byId.values()], academyToday(now), now.getTime());
  }, [openedAt, upcoming.data, results.data]);
  return (
    <FocusModeShell
      empty={<p className="type-small text-muted">{t("console.focus.fixtures.empty")}</p>}
      isOpen
      kpis={
        <KpiStrip label={t("console.focus.fixtures.title")}>
          <MetricKpi
            detail={t("console.focus.ofExpected", { expected: f.fixtures })}
            label={t("console.focus.fixtures.played")}
            progress={f.fixtures ? f.completed / f.fixtures : null}
            size="lg"
            value={f.completed}
          />
          <MetricKpi
            label={t("console.rest.competition.resultDue")}
            size="lg"
            tone={f.resultDue ? "warning" : undefined}
            value={f.resultDue}
          />
          <MetricKpi
            display={`${f.wins}–${f.draws}–${f.losses}`}
            label={t("console.focus.fixtures.record")}
            size="lg"
            value={f.wins}
          />
        </KpiStrip>
      }
      progress={f.progress}
      progressLabel={t("console.focus.fixtures.competitions")}
      title={t("console.focus.fixtures.title")}
      updatedAt={Math.max(upcoming.dataUpdatedAt, results.dataUpdatedAt)}
      onClose={onClose}
    />
  );
}
