import type { CompetitionRow } from "@academorix/api";
import { useCompetitions, useFixtures } from "@academorix/api/react";
import { COMPETITION_FORMAT_LABEL, competitionRecords } from "@academorix/domain";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { formatLabel, sportLabel } from "../sports-labels";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Competition → Analytics & history (plan §44, spec 051 task 3.5)
 *   /competition/history   every competition, newest first, with our record (W · D · L, win
 *                          rate) from completed fixtures and our final / current table position
 * A row opens the competition drawer under /competition/competitions/:id.
 */

export function CompetitionHistoryView() {
  const t = useT();
  const navigate = useNavigate();
  const competitions = useCompetitions();
  const results = useFixtures({ when: "results", oursOnly: true });
  const records = useMemo(() => competitionRecords(results.data ?? []), [results.data]);
  const rows = useMemo(
    () => [...(competitions.data ?? [])].sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
    [competitions.data],
  );
  const list = useResource({
    noun: "competition",
    plural: "competitions",
    module: "M11",
    list: competitions,
  });
  const ready = competitions.data && results.data;
  const pending = competitions.isPending || results.isPending;
  // Loading → skeleton; failed → "—".
  const figure = (v: number | null) => (ready ? v : pending ? undefined : null);
  const columns = historyColumns(t, records);

  const titles = rows.filter((c) => c.ourPosition === 1 && c.status !== "active").length;
  const error = competitions.error ?? results.error;
  return (
    <PageShell
      description={t("console.competition.history.description")}
      title={t("nav.item.competition-history")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={t("console.rest.competition.figures")}>
          <MetricKpi
            label={t("console.competition.history.kpi.competitions")}
            value={figure(rows.length)}
          />
          <MetricKpi
            label={t("console.rest.competition.kpi.played")}
            value={figure(records.total.played)}
          />
          <MetricKpi
            display={
              ready
                ? `${records.total.wins} · ${records.total.draws} · ${records.total.losses}`
                : undefined
            }
            label={t("console.competition.history.kpi.record")}
            value={figure(records.total.played)}
          />
          <MetricKpi
            kind="percent"
            label={t("console.competition.history.col.winRate")}
            value={figure(records.total.winPct === null ? null : records.total.winPct / 100)}
          />
          <MetricKpi label={t("console.competition.history.kpi.titles")} value={figure(titles)} />
        </KpiStrip>
        {error ? (
          <ErrorNote
            error={error}
            onRetry={() => void Promise.all([competitions.refetch(), results.refetch()])}
          />
        ) : pending ? (
          <RowsSkeleton label={t("console.rest.competition.loadingList")} rows={4} />
        ) : (
          <ResourceTable
            ariaLabel={t("nav.item.competition-history")}
            columns={columns}
            csvFilename="competition-history"
            empty={{ title: t("console.rest.competition.empty") }}
            getRowId={(c) => c.id}
            onView={(c) => void navigate(`/competition/competitions/${c.id}`)}
            resource={{ ...list, rows }}
          />
        )}
      </div>
    </PageShell>
  );
}

/** The history table columns. Module-level: its cells are not components defined during render. */
function historyColumns(
  t: ReturnType<typeof useT>,
  records: ReturnType<typeof competitionRecords>,
): readonly ResourceColumn<CompetitionRow>[] {
  const record = (c: CompetitionRow) => records.byCompetition.get(c.id);
  return [
    {
      id: "name",
      header: t("console.rest.competition.col.competition"),
      isPrimary: true,
      minWidth: 200,
      value: (c) => c.name,
      cell: (c) => (
        <span>
          <span className="font-semibold">{c.name}</span>
          <span className="type-small block text-muted">
            {sportLabel(t, c.sportKey)} · {c.ageGroup} ·{" "}
            {formatLabel(t, c.format, COMPETITION_FORMAT_LABEL[c.format])}
          </span>
        </span>
      ),
    },
    {
      id: "dates",
      header: t("console.competition.history.col.dates"),
      value: (c) => c.startsOn,
      cell: (c) => (
        <span className="type-small tabular-nums">
          {formatDate(c.startsOn)}
          {c.endsOn ? ` – ${formatDate(c.endsOn)}` : ""}
        </span>
      ),
    },
    {
      id: "status",
      header: t("console.competition.history.col.status"),
      value: (c) => t(`console.competition.history.status.${c.status}`),
    },
    {
      id: "record",
      header: t("console.competition.history.col.record"),
      align: "end",
      value: (c) => {
        const r = record(c);
        return r ? `${r.wins} · ${r.draws} · ${r.losses}` : "—";
      },
    },
    {
      id: "winPct",
      header: t("console.competition.history.col.winRate"),
      align: "end",
      value: (c) => {
        const pct = record(c)?.winPct;
        return pct === null || pct === undefined ? "—" : `${pct}%`;
      },
    },
    {
      id: "position",
      header: t("console.rest.competition.col.position"),
      align: "end",
      value: (c) => c.ourPosition ?? "—",
    },
  ];
}
