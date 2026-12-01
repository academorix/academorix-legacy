import type { IsoDate, ReportFilters } from "@academorix/domain";

import { DayField } from "@/components/platform/day-field";
import { useT } from "@/components/i18n/i18n";

import { PeriodSelect } from "./kit";
import { rangeProblem, withPeriod } from "./report-filters-model";

/*
 * The period of one report (R1-76): the period select with "Custom dates", and, for a custom
 * range, the two day fields. The report waits until both days are chosen and in order (the page
 * checks `isRangeReady`); an end before the start says so on the end field. The branch, sport and
 * team filters stay in `ReportFilterFields` (kit).
 */

export function ReportPeriodFields({
  filters,
  onChange,
}: {
  filters: ReportFilters;
  onChange: (f: ReportFilters) => void;
}) {
  const t = useT();
  const problem = rangeProblem(filters);
  return (
    <div className="flex flex-wrap items-start gap-3">
      <PeriodSelect
        custom
        value={filters.period}
        onChange={(period) => onChange(withPeriod(filters, period))}
      />
      {filters.period === "custom" ? (
        <>
          <DayField
            isRequired
            className="w-44"
            label={t("console.ops.reports.filter.from")}
            value={filters.from ?? ""}
            onChange={(v) =>
              onChange({ ...filters, from: (v || undefined) as IsoDate | undefined })
            }
          />
          <DayField
            isRequired
            className="w-44"
            errorMessage={
              problem === "order" ? t("console.ops.reports.filter.rangeInvalid") : undefined
            }
            isInvalid={problem === "order"}
            label={t("console.ops.reports.filter.to")}
            value={filters.to ?? ""}
            onChange={(v) => onChange({ ...filters, to: (v || undefined) as IsoDate | undefined })}
          />
        </>
      ) : null}
    </div>
  );
}
