import { EmptyState } from "@/components/platform/empty-state";
import type { MarketingReportQuery, MarketingReportRow } from "@academorix/api";
import { useMarketingReport, useMarketingReportCsv } from "@academorix/api/react";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button, Card, Description, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";
import { Notice, SummaryTable } from "@/components/platform";
import { isSecondFactorRequired } from "@/components/platform/errors";
import { notify } from "@/components/platform/notify";

import { monthRangeProblem } from "./campaigns-model";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import { useChannelLabel, useErrorText, useFormatNumber } from "./shared";

/*
 * /marketing/reports — campaigns aggregated by month × channel (5.3, Phase 1 basic): sent,
 * delivered, failed, opened, clicked, unsubscribed, and SMS units (segments — 8.5 basic;
 * Phase 2 meters them into credits). CSV export of the same range, queued as a background job
 * (row 20.14) and offered for download in the notification centre.
 */

const MEASURES = [
  "campaigns",
  "sent",
  "delivered",
  "failed",
  "opened",
  "clicked",
  "unsubscribed",
] as const;
const MONTH = /^\d{4}-\d{2}$/;

export function MarketingReportsView() {
  const t = useT();
  const { formatLocale } = useI18n();
  const channel = useChannelLabel();
  const n = useFormatNumber();
  const errorText = useErrorText();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const problem = monthRangeProblem(from, to);
  const query = useMemo<MarketingReportQuery>(
    () =>
      problem
        ? {}
        : {
            ...(MONTH.test(from) ? { from } : {}),
            ...(MONTH.test(to) ? { to } : {}),
          },
    [from, to, problem],
  );
  const q = useMarketingReport(query);
  const csv = useMarketingReportCsv();
  const monthFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(formatLocale, { month: "long", year: "numeric", timeZone: "UTC" }),
    [formatLocale],
  );
  const monthLabel = (ym: string) => monthFmt.format(new Date(`${ym}-15T00:00:00Z`));

  const exportCsv = async () => {
    try {
      // Row 20.14: a background job — the bell's "Running" group follows it and the finished
      // job offers the file there.
      await csv.mutateAsync(query);
      notify.info(exportQueuedMessage(t));
    } catch (e) {
      // Row 20.7: no second factor yet — the security enrolment prompt, not a generic error.
      if (isSecondFactorRequired(e)) notify.apiError(e);
      else notify.danger(t("marketing.report.exportFailed"), { description: errorText(e) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Button
            isDisabled={problem !== null}
            isPending={csv.isPending}
            variant="secondary"
            onPress={() => void exportCsv()}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("marketing.report.exportCsv")}
          </Button>
        }
        description={t("marketing.report.pageDescription")}
        title={t("marketing.report.pageTitle")}
      />
      <Card className="gap-0 p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
          <TextField className="w-48" value={from} onChange={setFrom}>
            <Label>{t("marketing.report.from")}</Label>
            <Input type="month" />
          </TextField>
          <TextField className="w-48" value={to} onChange={setTo}>
            <Label>{t("marketing.report.to")}</Label>
            <Input type="month" />
          </TextField>
          <Description className="pb-2">
            {q.data
              ? t("marketing.report.range", {
                  from: monthLabel(q.data.from),
                  to: monthLabel(q.data.to),
                })
              : t("marketing.report.defaultRange")}
          </Description>
        </div>
        {problem ? (
          <div className="px-4 pt-3">
            <Notice kind="warning">{t(`marketing.report.problem.${problem}`)}</Notice>
          </div>
        ) : null}
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.report.loading")} rows={5} />
          </div>
        ) : q.data.rows.length === 0 ? (
          <EmptyState title={t("marketing.report.empty")} why={t("marketing.report.emptyWhy")} />
        ) : (
          <SummaryTable
            caption={t("marketing.report.pageTitle")}
            columns={[
              {
                id: "month",
                header: t("marketing.report.month"),
                cell: (r) => monthLabel(r.month),
              },
              {
                id: "channel",
                header: t("marketing.audience.channel"),
                cell: (r) => channel(r.channel),
              },
              ...MEASURES.map((m) => ({
                id: m,
                header: t(`marketing.report.measure.${m}`),
                align: "end" as const,
                cell: (r: MarketingReportRow) => n(r[m]),
              })),
              {
                id: "units",
                header: t("marketing.report.measure.units"),
                align: "end" as const,
                cell: (r) => (r.channel === "sms" ? n(r.units) : "—"),
              },
            ]}
            getRowId={(r) => `${r.month}-${r.channel}`}
            minWidth={860}
            rows={q.data.rows}
          />
        )}
        <p className="type-small border-t border-separator px-4 py-3 text-muted">
          {t("marketing.report.unitsNote")}
        </p>
      </Card>
    </div>
  );
}
