import type { RetentionCohort } from "@academorix/domain";

import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

import { formatMonth } from "../format";
import { Panel } from "../ui";
import { pct } from "./kit";
import { cohortShade } from "./report-chart-model";

/*
 * Retention cohorts (R1-76): who is still training at each month-end, by the month they joined.
 * A SummaryTable; each cell prints its number and carries a single-hue shade of the first chart
 * colour (stronger = more retained), so colour is never the only signal.
 */

export function CohortGrid({
  months,
  cohorts,
}: {
  months: readonly string[];
  cohorts: readonly RetentionCohort[];
}) {
  const t = useT();
  const caption = t("console.ops.reports.chart.cohortCaption");
  const columns: SummaryColumn<RetentionCohort>[] = [
    {
      id: "cohort",
      header: t("console.ops.reports.chart.cohort"),
      cell: (c) =>
        c.cohort === "earlier"
          ? t("console.ops.reports.chart.joinedEarlier")
          : formatMonth(c.cohort),
    },
    {
      id: "size",
      header: t("console.ops.reports.chart.size"),
      align: "end",
      cell: (c) => c.size,
    },
    ...months.map((_, i): SummaryColumn<RetentionCohort> => ({
      id: `m${i}`,
      header: i === 0 ? t("console.ops.reports.chart.month0") : `+${i}`,
      align: "end",
      cell: (c) => {
        const share = c.retained[i];
        if (share === undefined) return "";
        const shade = cohortShade(share);
        return (
          <span
            className="block rounded-control px-2 py-1"
            style={
              shade === null
                ? undefined
                : { background: `color-mix(in oklab, var(--chart-1) ${shade}%, transparent)` }
            }
          >
            {pct(share)}
          </span>
        );
      },
    })),
  ];
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={caption}
      title={t("console.ops.reports.chart.cohortTitle")}
    >
      <SummaryTable<RetentionCohort>
        caption={caption}
        columns={columns}
        getRowId={(c) => c.cohort}
        rows={cohorts}
      />
    </Panel>
  );
}
