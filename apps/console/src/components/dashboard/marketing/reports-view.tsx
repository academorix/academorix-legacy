import type { MarketingReportQuery } from "@academorix/api";
import { useMarketingReport, useMarketingReportCsv } from "@academorix/api/react";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button, Card, Description, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useI18n, useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import { useChannelLabel, useErrorText, useFormatNumber } from "./shared";

/*
 * /marketing/reports — campaigns aggregated by month × channel (5.3, Phase 1 basic): sent,
 * delivered, failed, opened, clicked, unsubscribed, and SMS units (segments — 8.5 basic;
 * Phase 2 meters them into credits). CSV export of the same range.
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
  const query = useMemo<MarketingReportQuery>(
    () => ({
      ...(MONTH.test(from) ? { from } : {}),
      ...(MONTH.test(to) ? { to } : {}),
    }),
    [from, to],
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
      const file = await csv.mutateAsync(query);
      const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify.danger(t("marketing.report.exportFailed"), { description: errorText(e) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Button isPending={csv.isPending} variant="secondary" onPress={() => void exportCsv()}>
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
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.report.loading")} rows={5} />
          </div>
        ) : q.data.rows.length === 0 ? (
          <EmptyNote title={t("marketing.report.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <caption className="sr-only">{t("marketing.report.pageTitle")}</caption>
              <thead>
                <tr className="border-b border-separator text-xs text-muted">
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.report.month")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.audience.channel")}
                  </th>
                  {MEASURES.map((m) => (
                    <th key={m} className="px-3 py-2 text-end font-medium" scope="col">
                      {t(`marketing.report.measure.${m}`)}
                    </th>
                  ))}
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.report.measure.units")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.rows.map((r) => (
                  <tr
                    key={`${r.month}-${r.channel}`}
                    className="border-b border-separator last:border-b-0"
                  >
                    <th className="px-4 py-2 text-start font-normal" scope="row">
                      {monthLabel(r.month)}
                    </th>
                    <td className="px-4 py-2">{channel(r.channel)}</td>
                    {MEASURES.map((m) => (
                      <td key={m} className="px-3 py-2 text-end tabular-nums">
                        {n(r[m])}
                      </td>
                    ))}
                    <td className="px-4 py-2 text-end tabular-nums">
                      {r.channel === "sms" ? n(r.units) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="type-small border-t border-separator px-4 py-3 text-muted">
          {t("marketing.report.unitsNote")}
        </p>
      </Card>
    </div>
  );
}
