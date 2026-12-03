import type { SavedReportView } from "@academorix/api";
import type { ReportFilters, ReportKey } from "@academorix/domain";
import { Bookmark, Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { ExportButtons } from "./kit";
import { ReportSaveSheet } from "./report-save-sheet";

/*
 * The page actions of one report (R1-76): Save (name and share the filters on screen, or update the
 * saved report that is open), Schedule (needs a saved report: on an unsaved one it saves first, then
 * opens the schedule for the report just saved), and Print / CSV under `reports.export`. All three
 * are secondary: a report page has no main action. What the person may do is the server's answer
 * (`can`), never a role guess.
 */

type Sheet = "save" | "schedule" | null;

export function ReportViewActions({
  reportKey,
  filters,
  groupBy,
  savedReport,
  ready,
  can,
  run,
}: {
  reportKey: ReportKey;
  filters: ReportFilters;
  groupBy?: string;
  /** The saved report open through `?saved=`, if any. */
  savedReport: SavedReportView | null;
  /** The filters can run (a custom range has both days, in order). */
  ready: boolean;
  can: { export: boolean; schedule: boolean };
  /** The run on screen (rows, filter line, title), for the export reason dialog's words. */
  run?: { rows: number; scope: string; title: string };
}) {
  const t = useT();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<Sheet>(null);
  // Only the owner updates a saved report in place; anyone else saves a copy of their own.
  const mine = savedReport?.mine ? savedReport : null;

  const scheduleFor = (id: string) => void navigate(`/reports/schedules/new?saved=${id}`);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button isDisabled={!ready} size="sm" variant="secondary" onPress={() => setSheet("save")}>
        <Bookmark aria-hidden className="size-4" />
        {t("console.ops.reports.view.save")}
      </Button>
      {can.schedule ? (
        <Button
          isDisabled={!ready}
          size="sm"
          variant="secondary"
          onPress={() => (savedReport ? scheduleFor(savedReport.id) : setSheet("schedule"))}
        >
          <Clock aria-hidden className="size-4" />
          {t("console.ops.reports.view.schedule")}
        </Button>
      ) : null}
      <ExportButtons
        canExport={can.export && ready}
        input={{ key: reportKey, filters, groupBy: groupBy as never }}
        report={run?.title}
        rows={run?.rows}
        scope={run?.scope}
      />
      <ReportSaveSheet
        confirmLabel={
          sheet === "schedule" ? t("console.ops.reports.view.saveAndSchedule") : undefined
        }
        existing={sheet === "save" ? mine : null}
        filters={filters}
        groupBy={groupBy}
        isOpen={sheet !== null}
        reportKey={reportKey}
        onOpenChange={(open) => !open && setSheet(null)}
        onSaved={(saved) => {
          if (sheet === "schedule") return scheduleFor(saved.id);
          // The saved report is now the one open: a rename or a schedule starts from it.
          setParams(
            (p) => {
              const next = new URLSearchParams(p);
              next.set("saved", saved.id);
              return next;
            },
            { replace: true },
          );
        }}
      />
    </div>
  );
}
