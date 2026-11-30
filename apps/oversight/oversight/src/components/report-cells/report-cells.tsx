import type { ReportCell } from "@academorix/oversight-api";
import type { ReactNode } from "react";

import {
  CountValue,
  RateValue,
  SafetyValue,
  useSafetyText,
  usePrivacyText,
} from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * The cells and labels of a report (design canvas, board CcReports): a report is data, and a
 * figure about children arrives as a `count` or a `rate` already suppressed by the server, so it
 * prints as the same words as on every screen ("Fewer than 6", "Hidden"). The text form of a cell
 * is the one a CSV export holds: a cut cell is cut in the file too.
 */

/** A label of a report (a column, a section, a figure): the catalogue's, or the authority's band word. */
export function useReportLabel() {
  const { td, band } = useI18n();
  return (key: string, values?: Record<string, number | string>) =>
    key.startsWith("band_")
      ? band(key.slice("band_".length))
      : td(`oversight.reportDoc.label.${key}`, "", values);
}

/** A cell as plain text, for a CSV export or an accessible name. */
export function useReportCellText() {
  const { t, td, text, format } = useI18n();
  const { n, pct, date } = useFmt();
  const names = useNames();
  const privacy = usePrivacyText();
  const safety = useSafetyText();
  return (cell: ReportCell): string => {
    switch (cell.kind) {
      case "number":
        return n(cell.n);
      case "percent":
        return pct(cell.pct);
      case "count":
        return privacy.count(cell.value);
      case "rate":
        return privacy.rate(cell.value);
      case "safety":
        return safety(cell.value);
      case "minutes":
        return cell.n >= 120
          ? t("oversight.reportDoc.cell.hours", {
              n: format.number(cell.n / 60, { maximumFractionDigits: 1 }),
            })
          : t("oversight.reportDoc.cell.minutes", { n: n(cell.n) });
      case "days":
        return t("oversight.reportDoc.cell.days", { count: cell.n });
      case "date":
        return date(cell.date);
      case "office":
        return names.office(cell.id);
      case "academy":
        return text(cell.academy.name);
      case "sport":
        return t(`oversight.sport.${cell.sport}`);
      case "age":
        return t(`oversight.age.${cell.band}`);
      case "word":
        return td(`oversight.reportDoc.word.${cell.key}`, cell.key);
      case "none":
        return t("oversight.reportDoc.cell.none");
    }
  };
}

/** A cell as it is drawn: the privacy marks for what the server cut, plain words for the rest. */
export function useReportCell() {
  const text = useReportCellText();
  const { t } = useI18n();
  return (cell: ReportCell): ReactNode => {
    switch (cell.kind) {
      case "count":
        return <CountValue value={cell.value} />;
      case "rate":
        return <RateValue value={cell.value} />;
      case "safety":
        return <SafetyValue value={cell.value} />;
      case "none":
        return (
          <>
            <span aria-hidden className="text-muted">
              –
            </span>
            <span className="sr-only">{t("oversight.reportDoc.cell.none")}</span>
          </>
        );
      default:
        return text(cell);
    }
  };
}
