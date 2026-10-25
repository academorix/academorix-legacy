import type { OperatorBackgroundJob, OperatorCron, OperatorDeadLetter } from "@academorix/api";
import { useOperatorJobs, useOperatorRetryDeadLetter } from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader, ReasonDialog, Section } from "@/ui";

/*
 * Technical ops (ACA-505): the dead-letter queue (deliveries whose retries ran out — retry one
 * with roster `support` and a reason), background jobs running or finished in the last 24 hours,
 * and every cron with its schedule. Academy, channel / kind and redacted error text only: no
 * recipient, title or job label. Cron run history stays in the Encore Cloud dashboard.
 */
export function JobsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorJobs();
  const [target, setTarget] = useState<OperatorDeadLetter | null>(null);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const v = q.data;

  const academy = (x: { tenantId: string; tenantName: string | null }) => (
    <Link className="font-medium text-accent hover:underline" to={`/tenants/${x.tenantId}`}>
      {x.tenantName ?? x.tenantId}
    </Link>
  );
  const err = (e: string | null) =>
    e ? (
      <span className="block max-w-[320px] truncate text-muted" dir="ltr" title={e}>
        {e}
      </span>
    ) : (
      "—"
    );

  const deadColumns: DataGridColumn<OperatorDeadLetter>[] = [
    { id: "academy", header: t("ops.tenants.col.name"), isRowHeader: true, cell: academy },
    { id: "channel", header: t("ops.jobs.col.channel"), cell: (d) => d.channel },
    { id: "kind", header: t("ops.jobs.col.kind"), cell: (d) => <code dir="ltr">{d.kind}</code> },
    { id: "attempts", header: t("ops.jobs.col.attempts"), cell: (d) => format.number(d.attempts) },
    { id: "error", header: t("ops.jobs.col.error"), cell: (d) => err(d.error) },
    { id: "failed", header: t("ops.jobs.col.failedAt"), cell: (d) => format.date(d.failedAt) },
    ...(v.canRetry
      ? [
          {
            id: "actions",
            header: t("ops.tenants.col.actions"),
            cell: (d: OperatorDeadLetter) => (
              <Button
                aria-label={t("ops.jobs.retryOf", { academy: d.tenantName ?? d.tenantId })}
                size="sm"
                variant="secondary"
                onPress={() => setTarget(d)}
              >
                {t("ops.jobs.retry")}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const jobColumns: DataGridColumn<OperatorBackgroundJob>[] = [
    { id: "academy", header: t("ops.tenants.col.name"), isRowHeader: true, cell: academy },
    { id: "kind", header: t("ops.jobs.col.kind"), cell: (j) => <code dir="ltr">{j.kind}</code> },
    {
      id: "status",
      header: t("ops.jobs.col.status"),
      cell: (j) => (
        <span className={j.status === "failed" ? "text-danger" : undefined}>
          {t(`ops.jobs.status.${j.status}`)}
        </span>
      ),
    },
    {
      id: "progress",
      header: t("ops.jobs.col.progress"),
      cell: (j) => `${format.number(j.done)} / ${j.total === null ? "—" : format.number(j.total)}`,
    },
    { id: "error", header: t("ops.jobs.col.error"), cell: (j) => err(j.error) },
    { id: "updated", header: t("ops.jobs.col.updatedAt"), cell: (j) => format.date(j.updatedAt) },
  ];

  const cronColumns: DataGridColumn<OperatorCron>[] = [
    {
      id: "name",
      header: t("ops.jobs.col.cron"),
      isRowHeader: true,
      cell: (c) => <code dir="ltr">{c.name}</code>,
    },
    { id: "title", header: t("ops.jobs.col.does"), cell: (c) => c.title },
    {
      id: "schedule",
      header: t("ops.jobs.col.schedule"),
      cell: (c) => <code dir="ltr">{c.schedule}</code>,
    },
    { id: "service", header: t("ops.jobs.col.service"), cell: (c) => c.service },
  ];

  const grid = <T extends object>(
    label: string,
    columns: DataGridColumn<T>[],
    rows: readonly T[],
    id: (x: T) => string,
  ) => (
    <DataGrid<T>
      aria-label={label}
      columns={columns}
      contentClassName="min-w-[820px]"
      data={[...rows]}
      getRowId={id}
      scrollContainerClassName="overflow-auto"
      variant="secondary"
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.jobs.title")}>
        <Button size="sm" variant="secondary" onPress={() => void q.refetch()}>
          {t("ops.health.refresh")}
        </Button>
      </PageHeader>
      <p className="text-xs text-muted">{t("ops.jobs.note")}</p>
      <Section title={t("ops.jobs.dead")}>
        {v.deadLetters === null ? (
          <p className="text-sm text-muted">{t("ops.jobs.unavailable")}</p>
        ) : v.deadLetters.length === 0 ? (
          <Empty>{t("ops.jobs.deadEmpty")}</Empty>
        ) : (
          grid(t("ops.jobs.dead"), deadColumns, v.deadLetters, (d) => d.id)
        )}
      </Section>
      <Section title={t("ops.jobs.jobs")}>
        {v.jobs === null ? (
          <p className="text-sm text-muted">{t("ops.jobs.unavailable")}</p>
        ) : v.jobs.length === 0 ? (
          <Empty>{t("ops.jobs.jobsEmpty")}</Empty>
        ) : (
          grid(t("ops.jobs.jobs"), jobColumns, v.jobs, (j) => j.id)
        )}
      </Section>
      <Section title={t("ops.jobs.crons")}>
        <p className="mb-3 text-xs text-muted">{t("ops.jobs.cronsNote")}</p>
        {grid(t("ops.jobs.crons"), cronColumns, v.crons, (c) => c.name)}
      </Section>
      {target ? <RetryDialog letter={target} onClose={() => setTarget(null)} /> : null}
    </div>
  );
}

function RetryDialog({ letter, onClose }: { letter: OperatorDeadLetter; onClose: () => void }) {
  const { t } = useI18n();
  const retry = useOperatorRetryDeadLetter();
  return (
    <ReasonDialog
      body={t("ops.jobs.retryBody")}
      confirmLabel={t("ops.jobs.retry")}
      error={retry.error}
      isOpen
      isPending={retry.isPending}
      title={t("ops.jobs.retryOf", { academy: letter.tenantName ?? letter.tenantId })}
      onClose={onClose}
      onConfirm={(reason) => retry.mutate({ id: letter.id, reason }, { onSuccess: onClose })}
    />
  );
}
