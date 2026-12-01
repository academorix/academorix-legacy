import type { ShowcaseJob } from "@academorix/api";
import {
  useCancelShowcaseRender,
  useRetryShowcaseRender,
  useShowcaseRenderRows,
  useShowcaseRenders,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageShell } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { JobStateChip, SHOWCASE_PATH, useShowcaseWords } from "./shared";

/*
 * /marketing/showcase/renders — the render queue (board ProductionQueue, spec 059): what is being
 * made now, what waits (two at a time per academy, a setting), what failed (never counted; try
 * once more) and the month's renders. It renders on Academorix's own servers in the academy's data
 * region; nothing goes to an outside render service. The list refreshes itself while anything
 * renders or waits.
 */

function Actions({ job }: { job: ShowcaseJob }) {
  const t = useT();
  const cancel = useCancelShowcaseRender();
  const retry = useRetryShowcaseRender();
  if (job.state === "queued" || job.state === "rendering")
    return (
      <Button
        aria-label={t("console.showcase.job.cancelNamed", { piece: job.pieceTitle })}
        isDisabled={cancel.isPending}
        size="sm"
        variant="danger-soft"
        onPress={() => cancel.mutate({ id: job.id }, { onError: (e) => notify.apiError(e) })}
      >
        {t("console.showcase.job.cancel")}
      </Button>
    );
  if (job.state === "failed")
    return (
      <Button
        aria-label={t("console.showcase.job.retryNamed", { piece: job.pieceTitle })}
        isDisabled={retry.isPending}
        size="sm"
        variant="secondary"
        onPress={() => retry.mutate({ id: job.id }, { onError: (e) => notify.apiError(e) })}
      >
        {t("console.showcase.job.retry")}
      </Button>
    );
  return null;
}

function columns(
  t: ReturnType<typeof useT>,
  w: ReturnType<typeof useShowcaseWords>,
  date: (iso: string) => string,
): ResourceColumn<ShowcaseJob>[] {
  return [
    {
      id: "piece",
      header: t("console.showcase.col.piece"),
      value: (j) => j.pieceTitle,
      isPrimary: true,
    },
    {
      id: "format",
      header: t("console.showcase.col.formats"),
      value: (j) => `${w.format(j.format)} · ${w.language(j.language)}`,
      card: "subtitle",
    },
    {
      id: "state",
      header: t("console.showcase.col.status"),
      value: (j) => j.state,
      cell: (j) => <JobStateChip job={j} />,
      card: "status",
    },
    {
      id: "counts",
      header: t("console.showcase.col.counts"),
      value: (j) => (j.counted ? 1 : 0),
      cell: (j) =>
        j.counted ? t("console.showcase.job.counted") : t("console.showcase.job.notCounted"),
      card: "field",
    },
    {
      id: "started",
      header: t("console.showcase.col.started"),
      value: (j) => j.createdAt,
      cell: (j) => date(j.createdAt),
      card: "field",
    },
    {
      id: "actions",
      header: t("console.showcase.col.actions"),
      sortable: false,
      csv: false,
      cell: (j) => <Actions job={j} />,
    },
  ];
}

export function ShowcaseQueueView() {
  const { t, format } = useI18n();
  const w = useShowcaseWords();
  const navigate = useNavigate();
  const queue = useShowcaseRenders();
  const rows = useShowcaseRenderRows();
  const list = useResource({ noun: "render", plural: "renders", list: rows });
  const date = (iso: string) =>
    format.date(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const c = queue.data?.counts;
  const month = queue.data?.month;
  return (
    <PageShell
      actions={
        <Button size="sm" variant="primary" onPress={() => void navigate(SHOWCASE_PATH)}>
          {t("console.showcase.start.action")}
        </Button>
      }
      description={t("console.showcase.renders.intro")}
      title={t("console.showcase.renders.title")}
      variant="list"
    >
      <div className="space-y-5">
        {queue.isPending ? (
          <KpiStripSkeleton count={4} label={t("console.showcase.figures")} />
        ) : queue.error ? (
          <ErrorNote error={queue.error} onRetry={() => void queue.refetch()} />
        ) : (
          <KpiStrip label={t("console.showcase.figures")}>
            <MetricKpi
              label={t("console.showcase.status.rendering")}
              value={c?.rendering ?? null}
            />
            <MetricKpi label={t("console.showcase.job.waiting")} value={c?.waiting ?? null} />
            <MetricKpi label={t("console.showcase.job.failedToday")} value={c?.failed ?? null} />
            <MetricKpi
              display={
                month
                  ? t("console.showcase.month.of", { used: month.used, allowance: month.allowance })
                  : undefined
              }
              label={t("console.showcase.month.label")}
              value={month?.used ?? null}
            />
          </KpiStrip>
        )}
        <Notice kind="info" title={t("console.showcase.where.title")}>
          {t("console.showcase.where.body")}
        </Notice>
        {rows.error ? (
          <ErrorNote error={rows.error} onRetry={() => void rows.refetch()} />
        ) : rows.isPending ? (
          <RowsSkeleton label={t("console.showcase.renders.title")} rows={4} />
        ) : (
          <ResourceTable
            ariaLabel={t("console.showcase.renders.title")}
            autoLayouts={false}
            columns={columns(t, w, date)}
            csvFilename="showcase-renders"
            empty={{
              title: t("console.showcase.renders.empty"),
              description: t("console.showcase.renders.emptyWhy"),
              pictogram: "message",
            }}
            getRowId={(j) => j.id}
            initialSort={{ column: "started", direction: "descending" }}
            resource={list}
            onView={(j) => void navigate(`${SHOWCASE_PATH}/${j.pieceId}/output`)}
          />
        )}
      </div>
    </PageShell>
  );
}
