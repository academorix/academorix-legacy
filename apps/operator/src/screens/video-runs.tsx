import type { VideoRun, VideoRunsAcademy } from "@academorix/api";
import { useVideoOperatorRuns } from "@academorix/api/react";
import { Chip } from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";
import { Link } from "react-router";

import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import {
  Choice,
  Empty,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Toolbar,
} from "@/ui";

/*
 * Video analysis runs (lead's queue; board OpsVideoRuns, ADR 0041): for each academy in the window,
 * how many runs, how they ended and how long the GPU held them, failures by their stable code, and
 * the newest runs. Counts, words and seconds only: no athlete, no video, no error text. A run is
 * paid in Video Analytics videos, not credits (docs/plans/video-cost-and-credits-2026-11-17.md), so
 * the view shows videos used and held next to GPU time; money for the GPU comes with the price.
 */

type Days = "7" | "30" | "90";

const hours = (seconds: number) => Math.round((seconds / 3600) * 10) / 10;

export function VideoRunsScreen() {
  const { t } = useI18n();
  const [days, setDays] = useState<Days>("30");
  const [search, setSearch] = useState("");
  const q = useVideoOperatorRuns(Number(days));
  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.video.runs.desc")}
        title={t("ops.video.runs.title")}
      />
      <Toolbar>
        <Choice<Days>
          label={t("ops.video.runs.days")}
          options={(["7", "30", "90"] as const).map((id) => ({
            id,
            label: t("ops.video.runs.daysOption", { count: Number(id) }),
          }))}
          value={days}
          onChange={setDays}
        />
        <SearchBox label={t("ops.tenants.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <RunsBody
          academies={q.data.academies}
          failures={q.data.failures}
          recent={q.data.recent}
          search={search}
        />
      )}
    </div>
  );
}

function RunsBody({
  academies,
  failures,
  recent,
  search,
}: {
  academies: readonly VideoRunsAcademy[];
  failures: readonly { errorCode: string; count: number }[];
  recent: readonly VideoRun[];
  search: string;
}) {
  const { t, format } = useI18n();
  const shown = academies.filter((r) => matchesAcademy(search, { name: r.name, slug: r.tenantId }));
  const sum = (pick: (r: VideoRunsAcademy) => number) => academies.reduce((n, r) => n + pick(r), 0);
  const tiles = [
    { id: "runs", label: t("ops.video.runs.tile.runs"), value: format.number(sum((r) => r.runs)) },
    {
      id: "failed",
      label: t("ops.video.runs.tile.failed"),
      value: format.number(sum((r) => r.failed)),
    },
    {
      id: "gpu",
      label: t("ops.video.runs.tile.gpuHours"),
      value: format.number(hours(sum((r) => r.gpuSeconds))),
    },
    {
      id: "videos",
      label: t("ops.video.runs.tile.videos"),
      value: format.number(sum((r) => r.videosUsed)),
    },
  ];
  const academyColumns: DataGridColumn<VideoRunsAcademy>[] = [
    {
      id: "academy",
      header: t("ops.video.runs.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${r.tenantId}`}>
          {r.name || r.tenantId}
        </Link>
      ),
    },
    {
      id: "runs",
      header: t("ops.video.runs.col.runs"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.runs)}</span>,
    },
    {
      id: "succeeded",
      header: t("ops.video.runs.col.succeeded"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.succeeded)}</span>,
    },
    {
      id: "failed",
      header: t("ops.video.runs.col.failed"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.failed)}</span>,
    },
    {
      id: "open",
      header: t("ops.video.runs.col.open"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.open)}</span>,
    },
    {
      id: "gpu",
      header: t("ops.video.runs.col.gpuHours"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(hours(r.gpuSeconds))}</span>,
    },
    {
      id: "videos",
      header: t("ops.video.runs.col.videos"),
      align: "end",
      cell: (r) => (
        <span className="tabular-nums">{`${format.number(r.videosUsed)} / ${format.number(r.videosHeld)}`}</span>
      ),
    },
  ];
  const runColumns: DataGridColumn<VideoRun>[] = [
    {
      id: "academy",
      header: t("ops.video.runs.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${r.tenantId}`}>
          {r.name || r.tenantId}
        </Link>
      ),
    },
    {
      id: "when",
      header: t("ops.video.runs.col.when"),
      cell: (r) => <span dir="ltr">{format.dateTime(r.createdAt)}</span>,
    },
    {
      id: "runner",
      header: t("ops.video.runs.col.runner"),
      cell: (r) => t(`ops.video.runs.runner.${r.runner}`),
    },
    {
      id: "status",
      header: t("ops.video.runs.col.status"),
      cell: (r) => (
        <Chip size="sm" variant={r.status === "failed" ? "primary" : "soft"}>
          <Chip.Label>{t(`ops.video.runs.status.${r.status}`)}</Chip.Label>
        </Chip>
      ),
    },
    {
      id: "code",
      header: t("ops.video.runs.col.code"),
      cell: (r) => <span dir="ltr">{r.errorCode ?? "—"}</span>,
    },
    {
      id: "gpu",
      header: t("ops.video.runs.col.gpuSeconds"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.gpuSeconds)}</span>,
    },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((x) => (
          <KPI key={x.id} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="truncate">{x.label}</KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <span className="truncate text-2xl leading-tight tabular-nums">{x.value}</span>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <p className="text-xs text-muted">{t("ops.video.runs.note")}</p>
      {failures.length ? (
        <section aria-label={t("ops.video.runs.failuresTitle")} className="space-y-2">
          <h2 className="text-sm font-semibold">{t("ops.video.runs.failuresTitle")}</h2>
          <ul className="flex flex-wrap gap-2">
            {failures.map((f) => (
              <li key={f.errorCode}>
                <Chip size="sm" variant="soft">
                  <Chip.Label>{`${f.errorCode} · ${format.number(f.count)}`}</Chip.Label>
                </Chip>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {shown.length === 0 ? (
        <Empty>{t("ops.video.runs.empty")}</Empty>
      ) : (
        <DataGrid<VideoRunsAcademy>
          aria-label={t("ops.video.runs.academiesTitle")}
          columns={academyColumns}
          contentClassName="min-w-[720px]"
          data={[...shown]}
          getRowId={(r) => r.tenantId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
      {recent.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">{t("ops.video.runs.recentTitle")}</h2>
          <DataGrid<VideoRun>
            aria-label={t("ops.video.runs.recentTitle")}
            columns={runColumns}
            contentClassName="min-w-[720px]"
            data={[...recent]}
            getRowId={(r) => r.jobId}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        </section>
      ) : null}
    </>
  );
}
