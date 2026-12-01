import type { OversightSession, VisitExceptionCount } from "@academorix/oversight-api";
import { useVisitExceptionCounts } from "@academorix/oversight-api/react";
import { useState } from "react";

import { DayField } from "@/components/fields/fields";
import { QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Reports, "Visit exceptions" (PRESENCE-AND-PROOF.md section 4: "every way through is counted in reports"): the
 * exceptions inspectors reported, counted by kind over a period and the official's reach, how many still wait for the
 * office, and the starts that were not at the place. Counts of visits and academies, never of people: there is no
 * name here, and nothing about a child is in an exception. The period is a pair of optional days; the counts are
 * the server's (`getVisitExceptionCounts`).
 */

export function ExceptionCounts({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const wrongOrder = from !== "" && to !== "" && to < from;
  const counts = useVisitExceptionCounts({
    ...(from ? { from } : {}),
    ...(to && !wrongOrder ? { to } : {}),
  });

  const columns: SummaryColumn<VisitExceptionCount>[] = [
    {
      id: "kind",
      header: t("oversight.reports.exceptions.col.kind"),
      cell: (c) => t(`oversight.visitInbox.kind.${c.kind}`),
    },
    {
      id: "total",
      header: t("oversight.reports.exceptions.col.total"),
      align: "end",
      cell: (c) => n(c.total),
    },
    {
      id: "open",
      header: t("oversight.reports.exceptions.col.open"),
      align: "end",
      cell: (c) => n(c.open),
    },
  ];

  return (
    <div className="space-y-5" data-testid="exception-counts">
      <p className="max-w-3xl text-sm text-muted">{t("oversight.reports.exceptions.why")}</p>
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <DayField
          description={t("oversight.reports.exceptions.fromHint")}
          label={t("oversight.reports.exceptions.from")}
          onChange={setFrom}
        />
        <DayField
          description={t("oversight.reports.exceptions.toHint")}
          errorMessage={wrongOrder ? t("oversight.reports.exceptions.order") : undefined}
          label={t("oversight.reports.exceptions.to")}
          onChange={setTo}
        />
      </div>
      <QueryState query={counts} rows={6}>
        {(c) =>
          c.total === 0 && c.offSiteStarts === 0 ? (
            <EmptyState
              title={t("oversight.reports.exceptions.empty.title")}
              why={t("oversight.reports.exceptions.empty.why")}
            />
          ) : (
            <div className="space-y-4">
              <KpiTiles label={t("oversight.reports.exceptions.title")}>
                <KpiTile label={t("oversight.reports.exceptions.total")} value={n(c.total)} />
                <KpiTile label={t("oversight.reports.exceptions.open")} value={n(c.open)} />
                <KpiTile
                  hint={t("oversight.reports.exceptions.offSiteHint")}
                  label={t("oversight.reports.exceptions.offSite")}
                  value={n(c.offSiteStarts)}
                />
              </KpiTiles>
              <SummaryTable
                caption={t("oversight.reports.exceptions.title")}
                columns={columns}
                getRowId={(row) => row.kind}
                minWidth={420}
                rows={c.byKind}
              />
              <Notice title={t("oversight.reports.exceptions.counted")} />
              {session.can.reviewVisits ? (
                <ActionLink href="/inspections/exceptions">
                  {t("oversight.reports.exceptions.inbox")}
                </ActionLink>
              ) : null}
            </div>
          )
        }
      </QueryState>
    </div>
  );
}
