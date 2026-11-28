import type {
  FootageStanding,
  VideoFootage,
  VideoFootageAcademy,
  VideoRun,
  VideoRunsAcademy,
  VideoRunsMonth,
} from "@academorix/api";
import { useVideoOperatorRuns } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Button, Chip, Link } from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";

import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { videoRunsCsv } from "@/lib/video-runs-csv";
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
 * "Close to footage hours" (V21) shows each academy's videos this month against its plan's.
 */

type Days = "7" | "30" | "90";

const hours = (seconds: number) => Math.round((seconds / 3600) * 10) / 10;
/** Micro-US$ → integer US cents for the money formatter (an estimate, shown as US$). */
const cents = (micros: number) => Math.round(micros / 10_000);

/** How a run reads: a failed run that timed out or was cancelled says so. */
const statusWord = (r: VideoRun) =>
  r.status === "failed" && r.errorCode === "timeout"
    ? "timedOut"
    : r.status === "failed" && r.errorCode === "cancelled"
      ? "cancelled"
      : r.status;

/** Which machine ran it, as words (a closed set, so every runner has its catalogue key). */
const RUNNER_KEY: Record<VideoRun["runner"], AcademorixMessageKey> = {
  batch: "ops.video.runs.runner.batch",
  fake: "ops.video.runs.runner.fake",
  rfdetr: "ops.video.runs.runner.rfdetr",
};

/** The newest runs as a CSV file in this browser (counts and an estimate; nothing from a video). */
function exportRuns(runs: Parameters<typeof videoRunsCsv>[0]) {
  const blob = new Blob([videoRunsCsv(runs)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "video-runs.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function VideoRunsScreen() {
  const { t } = useI18n();
  const [days, setDays] = useState<Days>("30");
  const [search, setSearch] = useState("");
  const q = useVideoOperatorRuns(Number(days));
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <Button
              isDisabled={!q.data?.recent.length}
              variant="secondary"
              onPress={() => q.data && exportRuns(q.data.recent)}
            >
              {t("ops.video.runs.export")}
            </Button>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
          </>
        }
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
          footage={q.data.footage ?? null}
          month={q.data.month}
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
  footage,
  month,
  recent,
  search,
}: {
  academies: readonly VideoRunsAcademy[];
  footage: VideoFootage | null;
  month: VideoRunsMonth;
  failures: readonly { errorCode: string; count: number }[];
  recent: readonly VideoRun[];
  search: string;
}) {
  const { t, format } = useI18n();
  const usd = (micros: number) => format.money({ amountMinor: cents(micros), currency: "USD" });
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
    {
      id: "cost",
      label: t("ops.video.runs.tile.cost"),
      value: usd(sum((r) => r.estimatedCostMicros)),
    },
  ];
  const share =
    month.budgetMicros > 0 ? Math.min(100, (month.spendMicros / month.budgetMicros) * 100) : 0;
  const peak = Math.max(1, ...month.perDay.map((d) => d.runs));
  const academyColumns: DataGridColumn<VideoRunsAcademy>[] = [
    {
      id: "academy",
      header: t("ops.video.runs.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <Link className="font-medium" href={`/tenants/${r.tenantId}`}>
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
      id: "cost",
      header: t("ops.video.runs.col.cost"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{usd(r.estimatedCostMicros)}</span>,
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
        <Link className="font-medium" href={`/tenants/${r.tenantId}`}>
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
      cell: (r: VideoRun) => t(RUNNER_KEY[r.runner]),
    },
    {
      id: "status",
      header: t("ops.video.runs.col.status"),
      cell: (r) => (
        <Chip size="sm" variant={r.status === "failed" ? "primary" : "soft"}>
          <Chip.Label>{t(`ops.video.runs.status.${statusWord(r)}`)}</Chip.Label>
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
    {
      id: "cost",
      header: t("ops.video.runs.col.cost"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{usd(r.estimatedCostMicros)}</span>,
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
      <section
        aria-label={t("ops.video.runs.monthTitle")}
        className="space-y-2 rounded-lg border border-border p-4"
      >
        <h2 className="text-sm font-semibold">{t("ops.video.runs.monthTitle")}</h2>
        <p className="tabular-nums">
          {t("ops.video.runs.monthSpend", {
            spend: usd(month.spendMicros),
            budget: usd(month.budgetMicros),
          })}
        </p>
        <div
          aria-label={t("ops.video.runs.monthBar", { percent: Math.round(share) })}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(share)}
          className="h-2 overflow-hidden rounded-full bg-surface-secondary"
          role="progressbar"
        >
          <div className="h-full bg-accent" style={{ width: `${share}%` }} />
        </div>
        <p className="text-xs text-muted">{t("ops.video.runs.monthAlerts")}</p>
        <div
          aria-label={t("ops.video.runs.perDayTitle")}
          className="flex h-16 items-end gap-1"
          dir="ltr"
          role="img"
        >
          {month.perDay.map((d) => (
            <div
              key={d.day}
              className="min-h-px flex-1 rounded-t bg-foreground/40"
              style={{ height: `${(d.runs / peak) * 100}%` }}
              title={`${d.day}: ${d.runs}`}
            />
          ))}
        </div>
        <p className="text-xs text-muted">{t("ops.video.runs.perDayTitle")}</p>
      </section>
      <FootageSection footage={footage} search={search} />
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

/** How each standing reads: a word on a chip (colour is never the only signal). */
const STANDING_COLOR: Record<FootageStanding, "danger" | "warning" | "success"> = {
  used_up: "danger",
  close: "warning",
  ok: "success",
};

/**
 * Close to footage hours (V21): for each academy that used Video Analytics this month, its videos
 * against the plan's (raised by any contract figure) and the pack videos it still holds, in videos
 * and footage hours. Used up first, then close (from `closePercent`), then the rest.
 */
function FootageSection({ footage, search }: { footage: VideoFootage | null; search: string }) {
  const { t, format } = useI18n();
  const title = t("ops.video.footage.title");
  if (!footage)
    return (
      <section aria-label={title} className="space-y-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-sm text-muted">{t("ops.video.footage.unavailable")}</p>
      </section>
    );
  const perVideoHours = footage.minutesPerVideo / 60;
  const footageHours = (videos: number) => format.number(videos * perVideoHours);
  const shown = footage.academies.filter((r) =>
    matchesAcademy(search, { name: r.name, slug: r.tenantId }),
  );
  const close = footage.academies.filter((r) => r.standing !== "ok").length;
  const columns: DataGridColumn<VideoFootageAcademy>[] = [
    {
      id: "academy",
      header: t("ops.video.footage.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <Link className="font-medium" href={`/tenants/${r.tenantId}`}>
          {r.name || r.tenantId}
        </Link>
      ),
    },
    {
      id: "videos",
      header: t("ops.video.footage.col.videos"),
      align: "end",
      cell: (r) => (
        <span className="tabular-nums">
          {r.total === null
            ? format.number(r.used)
            : t("ops.video.footage.ofTotal", {
                used: format.number(r.used),
                total: format.number(r.total),
              })}
        </span>
      ),
    },
    {
      id: "hours",
      header: t("ops.video.footage.col.hours"),
      align: "end",
      cell: (r) => (
        <span className="tabular-nums">
          {r.total === null
            ? footageHours(r.used)
            : t("ops.video.footage.ofTotal", {
                used: footageHours(r.used),
                total: footageHours(r.total),
              })}
        </span>
      ),
    },
    {
      id: "plan",
      header: t("ops.video.footage.col.plan"),
      align: "end",
      cell: (r) =>
        r.allowance === null ? (
          t("ops.video.footage.noLimit")
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="tabular-nums">{format.number(r.allowance)}</span>
            {r.contract ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>{t("ops.video.footage.contract")}</Chip.Label>
              </Chip>
            ) : null}
          </span>
        ),
    },
    {
      id: "packs",
      header: t("ops.video.footage.col.packs"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.packsLeft)}</span>,
    },
    {
      id: "held",
      header: t("ops.video.footage.col.held"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.reserved)}</span>,
    },
    {
      id: "standing",
      header: t("ops.video.footage.col.standing"),
      cell: (r) => (
        <Chip color={STANDING_COLOR[r.standing]} size="sm" variant="soft">
          <Chip.Label>
            {r.standing === "close"
              ? t("ops.video.footage.standing.close", { percent: r.percent ?? 0 })
              : t(`ops.video.footage.standing.${r.standing}`)}
          </Chip.Label>
        </Chip>
      ),
    },
  ];
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-xs text-muted">
        {t("ops.video.footage.desc", {
          hours: perVideoHours,
          percent: footage.closePercent,
          day: format.date(footage.resetsAt),
        })}
      </p>
      {footage.academies.length ? (
        <p className="text-sm tabular-nums">
          {t("ops.video.footage.summary", {
            close,
            academies: footage.academies.length,
          })}
        </p>
      ) : null}
      {shown.length === 0 ? (
        <Empty>{t("ops.video.footage.empty")}</Empty>
      ) : (
        <DataGrid<VideoFootageAcademy>
          aria-label={title}
          columns={columns}
          contentClassName="min-w-[720px]"
          data={[...shown]}
          getRowId={(r) => r.tenantId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </section>
  );
}
